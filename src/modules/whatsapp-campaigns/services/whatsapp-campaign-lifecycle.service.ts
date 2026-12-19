import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { I18nBadRequestException } from '../support/errors';
import {} from '../constants/whatsapp.constants';
import { WaCampaign } from '../entities/whatsapp-campaign.entity';
import { WaCampaignRecipient } from '../entities/whatsapp-campaign-recipient.entity';
import { WaCampaignStatus, WaCampaignRecipientStatus } from '../enums';
import { cleanParameter } from '../utils/template-rules';
import { WaCampaignAccountsService } from './whatsapp-accounts.service';
import { WaCampaignAudienceService } from './whatsapp-audience.service';
import { WaCampaignQueue } from '../support/queue';
import { WaCampaignSenderService } from './whatsapp-campaign-sender.service';
import {
  resolveParameters,
  WaCampaignsService,
} from './whatsapp-campaigns.service';
import { WaCampaignInboxService } from './whatsapp-inbox.service';

// Bull delays are 32-bit milliseconds.
const MAX_SCHEDULE_AHEAD_MS = 24 * 24 * 60 * 60 * 1000;

/** Launch / schedule / pause / resume / cancel / test-send orchestration. */
@Injectable()
export class WaCampaignLifecycleService {
  private readonly logger = new Logger(WaCampaignLifecycleService.name);

  constructor(
    @InjectRepository(WaCampaignRecipient)
    private readonly recipients: Repository<WaCampaignRecipient>,
    private readonly queue: WaCampaignQueue,
    private readonly campaigns: WaCampaignsService,
    private readonly audience: WaCampaignAudienceService,
    private readonly sender: WaCampaignSenderService,
    private readonly accounts: WaCampaignAccountsService,
    private readonly inbox: WaCampaignInboxService,
  ) {}

  async launchNow(id: string): Promise<WaCampaign> {
    const campaign = await this.campaigns.findOne(id);
    await this.assertLaunchable(campaign);
    return this.startSending(campaign, [
      WaCampaignStatus.DRAFT,
      WaCampaignStatus.SCHEDULED,
    ]);
  }

  /** Called by the delayed queue job; a no-op if the schedule was withdrawn. */
  async launchScheduled(id: string): Promise<void> {
    const campaign = await this.campaigns.findOne(id).catch(() => null);
    if (!campaign || campaign.status !== WaCampaignStatus.SCHEDULED) return;
    try {
      await this.assertLaunchable(campaign);
    } catch (error) {
      if (error instanceof I18nBadRequestException) {
        // Something the owner can fix (account, template, list): nothing was
        // sent, so back to draft instead of the terminal FAILED.
        this.logger.warn(
          `Scheduled launch of ${id} returned to draft: ${error.i18nKey}`,
        );
        await this.campaigns
          .transition(id, WaCampaignStatus.DRAFT, { scheduledAt: null }, [
            WaCampaignStatus.SCHEDULED,
          ])
          .catch(() => undefined);
        return;
      }
      await this.failScheduledLaunch(id, error);
      return;
    }
    try {
      await this.startSending(campaign, [WaCampaignStatus.SCHEDULED]);
    } catch (error) {
      await this.failScheduledLaunch(id, error);
    }
  }

  async schedule(id: string, scheduledAt: Date): Promise<WaCampaign> {
    const delay = scheduledAt.getTime() - Date.now();
    if (delay <= 0) {
      throw new I18nBadRequestException('whatsapp.campaigns.schedule_in_past');
    }
    if (delay > MAX_SCHEDULE_AHEAD_MS) {
      throw new I18nBadRequestException('whatsapp.campaigns.schedule_too_far');
    }
    await this.assertLaunchable(await this.campaigns.findOne(id));
    const updated = await this.campaigns.transition(
      id,
      WaCampaignStatus.SCHEDULED,
      { scheduledAt },
      [WaCampaignStatus.DRAFT],
    );
    await this.queue.scheduleLaunch(id, delay);
    return updated;
  }

  async unschedule(id: string): Promise<WaCampaign> {
    const updated = await this.campaigns.transition(
      id,
      WaCampaignStatus.DRAFT,
      { scheduledAt: null },
      [WaCampaignStatus.SCHEDULED],
    );
    await this.removeLaunchJob(id);
    return updated;
  }

  pause(id: string): Promise<WaCampaign> {
    return this.campaigns.transition(
      id,
      WaCampaignStatus.PAUSED,
      { pausedReason: 'manual' },
      [WaCampaignStatus.SENDING],
    );
  }

  async resume(id: string): Promise<WaCampaign> {
    const campaign = await this.campaigns.findOne(id);
    // An account or template problem must be fixed before resuming.
    await this.accounts.getReady(campaign.workspaceId);
    const updated = await this.campaigns.transition(
      id,
      WaCampaignStatus.SENDING,
      { pausedReason: null },
      [WaCampaignStatus.PAUSED],
    );
    await this.sender.enqueueChunk(id);
    return updated;
  }

  async cancel(id: string): Promise<WaCampaign> {
    const updated = await this.campaigns.cancel(id);
    await this.removeLaunchJob(id);
    return updated;
  }

  /** Sends the campaign's message to up to five numbers; not counted in stats. */
  async sendTest(
    id: string,
    actorUserId: string,
    phones: string[],
  ): Promise<{ phone: string; sent: boolean; errorCode: string | null }[]> {
    const campaign = await this.campaigns.findOne(id);
    this.campaigns.assertContentReady(campaign);
    const account = await this.accounts.getReady(campaign.workspaceId);
    const sample = await this.recipients.findOne({
      where: { campaignId: id },
      order: { createdAt: 'ASC' },
    });
    const parameters = resolveParameters(campaign.bodyParameters, {
      name: sample?.name ?? null,
      variables: sample?.variables ?? {},
    }).map(
      (value, index) =>
        cleanParameter(value) ||
        // No list yet: show which column fills the variable.
        `{{${campaign.bodyParameters[index]?.value ?? index + 1}}}`,
    );
    const headerImageMediaId = await this.testHeaderMedia(campaign);

    const results: {
      phone: string;
      sent: boolean;
      errorCode: string | null;
    }[] = [];
    for (const phone of [...new Set(phones.map((p) => p.trim()))]) {
      results.push(
        await this.inbox.sendCampaignTest(account, actorUserId, phone, {
          requestId: randomUUID(),
          template: {
            name: campaign.templateName!,
            language: campaign.templateLanguage!,
            category: campaign.templateCategory ?? '',
          },
          header: campaign.templateHeaderText,
          body: campaign.templateBody!,
          footer: campaign.templateFooter,
          parameters,
          headerImageMediaId,
        }),
      );
    }
    return results;
  }

  /** A test of an IMAGE template needs the header uploaded to Meta first. */
  private async testHeaderMedia(
    campaign: WaCampaign,
  ): Promise<string | undefined> {
    if (campaign.templateHeaderFormat !== 'IMAGE') return undefined;
    const account = await this.accounts.getReady(campaign.workspaceId);
    const file = await this.audience.headerImage(campaign.id);
    const upload = await this.accounts
      .apiFor(account)
      .uploadMedia(file.data, file.contentType, file.fileName);
    if (!upload.ok) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.header_upload_failed',
        {
          reason: upload.code,
        },
      );
    }
    return upload.mediaId;
  }

  private async assertLaunchable(campaign: WaCampaign): Promise<void> {
    await this.accounts.getReady(campaign.workspaceId);
    this.campaigns.assertContentReady(campaign);
    const total = await this.recipients.countBy({ campaignId: campaign.id });
    if (total === 0) {
      throw new I18nBadRequestException('whatsapp.campaigns.no_audience');
    }
  }

  private async startSending(
    campaign: WaCampaign,
    only: WaCampaignStatus[],
  ): Promise<WaCampaign> {
    // Compare-and-set: exactly one caller wins the launch.
    const sending = await this.campaigns.transition(
      campaign.id,
      WaCampaignStatus.SENDING,
      { startedAt: new Date(), pausedReason: null },
      only,
    );
    await this.removeLaunchJob(campaign.id);
    try {
      await this.audience.skipOptedOut(campaign);
      await this.campaigns.refreshCounters(campaign.id);
      const pending = await this.recipients.countBy({
        campaignId: campaign.id,
        status: WaCampaignRecipientStatus.PENDING,
      });
      if (pending === 0) {
        return this.campaigns.transition(
          campaign.id,
          WaCampaignStatus.COMPLETED,
          { completedAt: new Date() },
        );
      }
      await this.sender.enqueueChunk(campaign.id);
      return sending;
    } catch (error) {
      await this.campaigns
        .transition(campaign.id, WaCampaignStatus.FAILED, {
          completedAt: new Date(),
        })
        .catch(() => undefined);
      throw error;
    }
  }

  private async failScheduledLaunch(id: string, error: unknown): Promise<void> {
    this.logger.error(
      `Scheduled launch of ${id} failed: ${(error as Error).message}`,
    );
    await this.campaigns
      .transition(id, WaCampaignStatus.FAILED, {
        completedAt: new Date(),
      })
      .catch(() => undefined);
  }

  private async removeLaunchJob(id: string): Promise<void> {
    await this.queue.cancelLaunch(id);
  }
}
