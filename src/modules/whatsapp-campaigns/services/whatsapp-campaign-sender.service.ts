import { Injectable, Logger } from '@nestjs/common';
import { WaCampaignQueue } from '../support/queue';
import { WA_CAMPAIGN } from '../support/campaign-config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {} from '../constants/whatsapp.constants';
import { WaCampaign } from '../entities/whatsapp-campaign.entity';
import { WaCampaignRecipient } from '../entities/whatsapp-campaign-recipient.entity';
import {
  WaCampaignStatus,
  WaCampaignOptOutReason,
  WaCampaignRecipientStatus,
} from '../enums';
import { cleanParameter } from '../utils/template-rules';
import { WaCampaignAccountsService } from './whatsapp-accounts.service';
import {
  resolveParameters,
  WaCampaignsService,
} from './whatsapp-campaigns.service';
import { WaCampaignApi } from './whatsapp-graph.client';
import { WaCampaignMediaService } from './whatsapp-media.service';
import { WaCampaignOptOutsService } from './whatsapp-opt-outs.service';

const MAX_ATTEMPTS = 3;
const IDLE_RECHECK_MS = 30_000;
const DAILY_LIMIT_RECHECK_MS = 60 * 60 * 1000;
const CHUNK_ERROR_RETRY_MS = 60_000;
/** Meta keeps an uploaded media id for 30 days; upload again a bit before. */
const HEADER_MEDIA_MAX_AGE_MS = 25 * 24 * 60 * 60 * 1000;

/**
 * Meta errors about the sender, not the recipient: every other message would
 * fail the same way, so the campaign pauses with the code as its reason.
 * 0/190 token, 3/10/200 permission, 368 blocked for policy, 131031 account
 * locked, 131042 payment, 131045/133010 number not registered, 132xxx the
 * template (missing, paused, disabled, wrong parameters).
 */
export const SENDER_ERROR_CODES = new Set([
  'not_configured',
  'meta_0',
  'meta_3',
  'meta_10',
  'meta_190',
  'meta_200',
  'meta_368',
  'meta_131008',
  'meta_131031',
  'meta_131042',
  'meta_131045',
  'meta_132000',
  'meta_132001',
  'meta_132007',
  'meta_132012',
  'meta_132015',
  'meta_132016',
  'meta_133010',
]);
/** The user stopped marketing messages from this business. */
export const META_STOPPED_CODE = 'meta_131050';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type HeaderOutcome =
  { ok: true; mediaId?: string } | { ok: false; retry: boolean; code: string };

/**
 * Sends a campaign one chunk at a time; each chunk queues the next. Rows are
 * claimed with `FOR UPDATE SKIP LOCKED`, so two workers never send the same
 * one, and anything that may have reached Meta is never sent again.
 */
@Injectable()
export class WaCampaignSenderService {
  private readonly logger = new Logger(WaCampaignSenderService.name);

  constructor(
    @InjectRepository(WaCampaign)
    private readonly campaignRepo: Repository<WaCampaign>,
    @InjectRepository(WaCampaignRecipient)
    private readonly recipients: Repository<WaCampaignRecipient>,
    private readonly queue: WaCampaignQueue,
    private readonly dataSource: DataSource,
    private readonly campaigns: WaCampaignsService,
    private readonly accounts: WaCampaignAccountsService,
    private readonly media: WaCampaignMediaService,
    private readonly optOuts: WaCampaignOptOutsService,
  ) {}

  enqueueChunk(campaignId: string, delayMs = 0): Promise<void> {
    return this.queue.enqueueChunk(campaignId, delayMs);
  }

  /**
   * One link of the per-campaign job chain. An unexpected error would end the
   * chain and leave the campaign `sending` forever, so the next link is
   * queued with a delay before rethrowing.
   */
  async processChunk(campaignId: string): Promise<void> {
    try {
      await this.runChunk(campaignId);
    } catch (error) {
      this.logger.error(
        `WhatsApp campaign ${campaignId} chunk failed, retrying in ${CHUNK_ERROR_RETRY_MS / 1000}s: ${(error as Error).message}`,
      );
      try {
        await this.enqueueChunk(campaignId, CHUNK_ERROR_RETRY_MS);
      } catch {
        // Queue unavailable as well; the original error is what matters.
      }
      throw error;
    }
  }

  private async runChunk(campaignId: string): Promise<void> {
    const campaign = await this.campaignRepo.findOneBy({ id: campaignId });
    if (!campaign || campaign.status !== WaCampaignStatus.SENDING) return;

    const account = await this.accounts.find(campaign.workspaceId);
    if (!account?.verifiedAt) {
      // Number disconnected mid-send: hold instead of failing the whole list.
      await this.pauseSending(campaignId, 'account_removed');
      return;
    }
    const remaining =
      account.dailyLimit - (await this.accounts.sentLast24h(account));
    if (remaining <= 0) {
      // Stay `sending`; the rest goes out as the 24 h window frees up.
      await this.enqueueChunk(campaignId, DAILY_LIMIT_RECHECK_MS);
      return;
    }
    const chunkSize = Math.min(WA_CAMPAIGN.chunkSize, remaining);
    const perSecond = WA_CAMPAIGN.ratePerSecond;

    await this.recoverStale(campaignId, WA_CAMPAIGN.staleSendingMinutes);

    const api = this.accounts.apiFor(account);
    const header = await this.headerMedia(campaign, api);
    if (!header.ok) {
      if (header.retry) {
        await this.enqueueChunk(campaignId, CHUNK_ERROR_RETRY_MS);
      } else {
        await this.pauseSending(campaignId, header.code);
      }
      return;
    }

    const batch = await this.claimBatch(campaignId, chunkSize);
    if (batch.length === 0) {
      await this.finishOrWait(campaignId);
      return;
    }

    for (const [index, recipient] of batch.entries()) {
      const stopCode = await this.deliver(
        campaign,
        api,
        header.mediaId,
        recipient,
      );
      if (stopCode) {
        await this.release(batch.slice(index + 1).map((row) => row.id));
        await this.pauseSending(campaignId, stopCode);
        await this.campaigns.refreshCounters(campaignId);
        return;
      }
      await sleep(Math.ceil(1000 / perSecond));
    }

    await this.campaigns.refreshCounters(campaignId);
    await this.enqueueChunk(campaignId);
  }

  /** Returns a code when the whole campaign must stop (a sender problem). */
  private async deliver(
    campaign: WaCampaign,
    api: WaCampaignApi,
    headerMediaId: string | undefined,
    recipient: WaCampaignRecipient,
  ): Promise<string | null> {
    // Honour opt-outs that happened after the launch.
    if (await this.optOuts.isOptedOut(recipient.phone, campaign.workspaceId)) {
      await this.recipients.update(
        { id: recipient.id },
        { status: WaCampaignRecipientStatus.SKIPPED_OPTED_OUT },
      );
      return null;
    }

    const parameters = resolveParameters(
      campaign.bodyParameters,
      recipient,
    ).map(cleanParameter);
    if (parameters.some((value) => !value)) {
      // An empty cell would be rejected by Meta: fail this row only.
      await this.recipients.update(
        { id: recipient.id },
        {
          status: WaCampaignRecipientStatus.FAILED,
          lastError: 'empty_variable',
        },
      );
      return null;
    }

    const result = await api.sendTemplate(recipient.phone, {
      name: campaign.templateName!,
      language: campaign.templateLanguage!,
      bodyParameters: parameters,
      headerImageMediaId: headerMediaId,
    });

    switch (result.outcome) {
      case 'SENT':
        await this.dataSource.query(
          `UPDATE wa_campaign_recipients
              SET status = 'sent', "provider_message_id" = $2, "sent_at" = now(),
                  "last_error" = NULL, "updated_at" = now(),
                  "delivery_status" = CASE WHEN "delivery_status" = 'none'
                    THEN 'sent'::wa_delivery_status_enum ELSE "delivery_status" END
            WHERE id = $1`,
          [recipient.id, result.messageId],
        );
        return null;
      case 'RETRY':
        await this.recipients.update(
          { id: recipient.id },
          {
            status:
              recipient.attempts >= MAX_ATTEMPTS
                ? WaCampaignRecipientStatus.FAILED
                : WaCampaignRecipientStatus.PENDING,
            lastError: result.code.slice(0, 60),
          },
        );
        return null;
      case 'UNKNOWN':
        this.logger.warn(
          `Recipient ${recipient.id} of campaign ${campaign.id} unknown: ${result.code}`,
        );
        await this.recipients.update(
          { id: recipient.id },
          {
            status: WaCampaignRecipientStatus.UNKNOWN,
            lastError: result.code.slice(0, 60),
          },
        );
        return null;
      case 'FAILED':
        if (SENDER_ERROR_CODES.has(result.code)) {
          this.logger.warn(
            `WhatsApp campaign ${campaign.id} paused: ${result.code}`,
          );
          await this.release([recipient.id]);
          return result.code;
        }
        await this.recipients.update(
          { id: recipient.id },
          {
            status: WaCampaignRecipientStatus.FAILED,
            lastError: result.code.slice(0, 60),
          },
        );
        if (result.code === META_STOPPED_CODE) {
          await this.optOuts
            .optOut(
              recipient.phone,
              campaign.workspaceId,
              WaCampaignOptOutReason.META_STOPPED,
              campaign.id,
            )
            .catch(() => undefined);
        }
        return null;
    }
  }

  /** The header image's Meta id, uploading our stored copy when needed. */
  private async headerMedia(
    campaign: WaCampaign,
    api: WaCampaignApi,
  ): Promise<HeaderOutcome> {
    if (campaign.templateHeaderFormat !== 'IMAGE') return { ok: true };
    const fresh =
      campaign.headerMetaMediaId &&
      campaign.headerMetaMediaUploadedAt &&
      Date.now() - campaign.headerMetaMediaUploadedAt.getTime() <
        HEADER_MEDIA_MAX_AGE_MS;
    if (fresh) return { ok: true, mediaId: campaign.headerMetaMediaId! };
    if (!campaign.headerMediaId) {
      return { ok: false, retry: false, code: 'header_image_missing' };
    }
    const file = await this.media.campaignFile(
      campaign.headerMediaId,
      campaign.id,
    );
    const upload = await api.uploadMedia(
      file.data,
      file.contentType,
      file.fileName,
    );
    if (!upload.ok) {
      this.logger.warn(
        `Header upload for campaign ${campaign.id} failed: ${upload.code}`,
      );
      return { ok: false, retry: upload.retry, code: upload.code };
    }
    await this.campaignRepo.update(
      { id: campaign.id },
      {
        headerMetaMediaId: upload.mediaId,
        headerMetaMediaUploadedAt: new Date(),
      },
    );
    return { ok: true, mediaId: upload.mediaId };
  }

  /** CAS so a concurrent cancel is not overwritten. */
  private async pauseSending(
    campaignId: string,
    reason: string,
  ): Promise<void> {
    await this.campaignRepo.update(
      { id: campaignId, status: WaCampaignStatus.SENDING },
      {
        status: WaCampaignStatus.PAUSED,
        pausedReason: reason.slice(0, 60),
      },
    );
  }

  private async release(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.dataSource.query(
      `UPDATE wa_campaign_recipients
          SET status = 'pending', attempts = GREATEST(attempts - 1, 0), "updated_at" = now()
        WHERE id = ANY($1::uuid[]) AND status = 'sending'`,
      [ids],
    );
  }

  /** Atomically claims up to `limit` pending rows; safe with concurrent workers. */
  private async claimBatch(
    campaignId: string,
    limit: number,
  ): Promise<WaCampaignRecipient[]> {
    const result: unknown = await this.dataSource.query(
      `UPDATE wa_campaign_recipients
          SET status = 'sending', attempts = attempts + 1, "updated_at" = now()
        WHERE id IN (
          SELECT id FROM wa_campaign_recipients
           WHERE "campaign_id" = $1 AND status = 'pending'
           ORDER BY "created_at", id
           LIMIT $2
           FOR UPDATE SKIP LOCKED)
        RETURNING *`,
      [campaignId, limit],
    );
    const rows =
      Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
    return rows as WaCampaignRecipient[];
  }

  /** A worker that died mid-send leaves `sending` rows: they become unknown. */
  private async recoverStale(
    campaignId: string,
    minutes: number,
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE wa_campaign_recipients
          SET status = 'unknown', "last_error" = 'stale_claim', "updated_at" = now()
        WHERE "campaign_id" = $1 AND status = 'sending'
          AND "updated_at" < now() - ($2 || ' minutes')::interval`,
      [campaignId, String(minutes)],
    );
  }

  private async finishOrWait(campaignId: string): Promise<void> {
    const inFlight = await this.recipients.countBy({
      campaignId,
      status: WaCampaignRecipientStatus.SENDING,
    });
    if (inFlight > 0) {
      await this.enqueueChunk(campaignId, IDLE_RECHECK_MS);
      return;
    }
    await this.campaigns.refreshCounters(campaignId);
    await this.campaignRepo.update(
      { id: campaignId, status: WaCampaignStatus.SENDING },
      { status: WaCampaignStatus.COMPLETED, completedAt: new Date() },
    );
  }
}
