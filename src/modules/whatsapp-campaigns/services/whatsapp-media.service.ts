import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';
import { I18nNotFoundException } from '../support/errors';
import { MAX_MEDIA_BYTES } from '../constants/whatsapp.constants';
import { WaCampaignMedia } from '../entities/whatsapp-media.entity';
import { WaCampaignMediaState } from '../enums';
import { WaCampaignAccountsService } from './whatsapp-accounts.service';

/** Attempts before an inbound download is given up. */
const MAX_ATTEMPTS = 5;
/** A claim older than this is considered abandoned (process restarted mid-download). */
const CLAIM_TTL = '2 minutes';
/** Meta keeps inbound media for about 30 days; we stop trying well before. */
const GIVE_UP_AFTER = '7 days';
const RETRY_PER_PASS = 5;

/** Shown in the browser as-is; anything else is downloaded as a file. */
const INLINE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/3gpp',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
]);

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'application/pdf': 'pdf',
};

export interface InboundMediaInfo {
  metaMediaId: string;
  mimeType: string;
  fileName: string | null;
}

export interface StoredFile {
  data: Buffer;
  /** Safe to send as Content-Type. */
  contentType: string;
  /** Show inline (image, video, audio) or download as a file. */
  inline: boolean;
  fileName: string;
}

/** Bare `type/subtype`, lowercase; anything odd becomes a generic binary type. */
export const cleanMime = (value: string | null | undefined): string => {
  const base = (value ?? '').split(';')[0].trim().toLowerCase();
  return /^[a-z]+\/[a-z0-9.+-]{1,80}$/.test(base)
    ? base
    : 'application/octet-stream';
};

/**
 * Files of the inbox and campaign headers. Inbound media is recorded
 * `pending` with the message and downloaded after commit; a timer retries
 * what is left. Claims are conditional updates, so two processes never
 * download the same file. Bytes are never logged.
 */
@Injectable()
export class WaCampaignMediaService {
  private readonly logger = new Logger(WaCampaignMediaService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly accounts: WaCampaignAccountsService,
  ) {}

  /** Inside the webhook transaction: one pending download for the message. */
  async recordInbound(
    manager: EntityManager,
    accountId: string,
    inboundId: string,
    info: InboundMediaInfo,
  ): Promise<string | null> {
    const inserted = await manager
      .createQueryBuilder()
      .insert()
      .into(WaCampaignMedia)
      .values({
        accountId,
        inboundId,
        metaMediaId: info.metaMediaId,
        mimeType: cleanMime(info.mimeType),
        fileName: info.fileName?.slice(0, 255) ?? null,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return (inserted.raw as Array<{ id: string }>)[0]?.id ?? null;
  }

  /** A file someone uploaded (inbox attachment or campaign header image). */
  async storeUploaded(
    owner: { accountId: string; replyId?: string; campaignId?: string },
    file: { data: Buffer; mimeType: string; fileName: string },
    metaMediaId: string | null = null,
  ): Promise<string> {
    const result = await this.dataSource.getRepository(WaCampaignMedia).insert({
      accountId: owner.accountId,
      replyId: owner.replyId ?? null,
      campaignId: owner.campaignId ?? null,
      metaMediaId,
      mimeType: file.mimeType,
      fileName: file.fileName.slice(0, 255),
      sizeBytes: file.data.length,
      data: file.data,
      state: WaCampaignMediaState.STORED,
      storedAt: new Date(),
    });
    return (result.identifiers[0] as { id: string }).id;
  }

  async removeCampaignMedia(campaignId: string): Promise<void> {
    await this.dataSource.getRepository(WaCampaignMedia).delete({ campaignId });
  }

  /** Downloads one pending file if nobody else holds it. Never throws. */
  async download(id: string): Promise<void> {
    try {
      await this.downloadOnce(id);
    } catch (error) {
      this.logger.warn(`Media ${id} download failed: ${(error as Error).name}`);
    }
  }

  @Interval('whatsapp-media-retry', 60_000)
  async retryPending(limit = RETRY_PER_PASS): Promise<number> {
    try {
      await this.dataSource.query(
        `UPDATE wa_media SET state = 'failed', "error_code" = 'gave_up', "claimed_at" = NULL
          WHERE state = 'pending' AND "created_at" < now() - interval '${GIVE_UP_AFTER}'`,
      );
      const rows = await this.dataSource.query<{ id: string }[]>(
        `SELECT id FROM wa_media
          WHERE state = 'pending' AND attempts < $1
            AND ("claimed_at" IS NULL OR "claimed_at" < now() - interval '${CLAIM_TTL}')
          ORDER BY "created_at"
          LIMIT $2`,
        [MAX_ATTEMPTS, limit],
      );
      for (const { id } of rows) await this.download(id);
      return rows.length;
    } catch (error) {
      this.logger.warn(`Media retry pass failed: ${(error as Error).message}`);
      return 0;
    }
  }

  /** The stored bytes; 404 unless stored and owned by the account. */
  async file(id: string, accountId: string): Promise<StoredFile> {
    const media = await this.dataSource
      .getRepository(WaCampaignMedia)
      .createQueryBuilder('m')
      .addSelect('m.data')
      .where('m.id = :id AND m.accountId = :accountId AND m.state = :state', {
        id,
        accountId,
        state: WaCampaignMediaState.STORED,
      })
      .getOne();
    if (!media?.data) {
      throw new I18nNotFoundException('whatsapp.campaigns.media_not_found');
    }
    return this.toFile(media);
  }

  /** A campaign's header image, whatever account it was uploaded under. */
  async campaignFile(mediaId: string, campaignId: string): Promise<StoredFile> {
    const media = await this.dataSource
      .getRepository(WaCampaignMedia)
      .createQueryBuilder('m')
      .addSelect('m.data')
      .where('m.id = :id AND m.campaignId = :campaignId', {
        id: mediaId,
        campaignId,
      })
      .getOne();
    if (!media?.data) {
      throw new I18nNotFoundException('whatsapp.campaigns.media_not_found');
    }
    return this.toFile(media);
  }

  private toFile(media: WaCampaignMedia): StoredFile {
    const inline = INLINE_TYPES.has(media.mimeType);
    return {
      data: media.data!,
      contentType: inline ? media.mimeType : cleanMime(media.mimeType),
      inline,
      fileName: media.fileName ?? `file.${EXTENSIONS[media.mimeType] ?? 'bin'}`,
    };
  }

  private async downloadOnce(id: string): Promise<void> {
    // UPDATE … RETURNING through TypeORM answers [rows, affected].
    const [[claimed]] = await this.dataSource.query<
      [
        Array<{
          metaMediaId: string | null;
          attempts: number;
          accountId: string;
        }>,
        number,
      ]
    >(
      `UPDATE wa_media SET attempts = attempts + 1, "claimed_at" = now()
        WHERE id = $1 AND state = 'pending' AND attempts < $2
          AND ("claimed_at" IS NULL OR "claimed_at" < now() - interval '${CLAIM_TTL}')
      RETURNING "meta_media_id", attempts, "account_id"`,
      [id, MAX_ATTEMPTS],
    );
    if (!claimed) return; // stored, given up, or another process has it
    const account = await this.accounts.findById(claimed.accountId);
    if (!claimed.metaMediaId || !account) {
      await this.finish(id, WaCampaignMediaState.FAILED, {
        code: 'no_media_id',
      });
      return;
    }
    const result = await this.accounts
      .apiFor(account)
      .downloadMedia(claimed.metaMediaId, MAX_MEDIA_BYTES);
    if (result.ok) {
      await this.dataSource.query(
        `UPDATE wa_media
            SET state = 'stored', data = $2, "size_bytes" = $3, "stored_at" = now(),
                "mime_type" = CASE WHEN "mime_type" = 'application/octet-stream' THEN $4 ELSE "mime_type" END,
                "claimed_at" = NULL, "error_code" = NULL
          WHERE id = $1 AND state = 'pending'`,
        [id, result.data, result.data.length, cleanMime(result.mimeType)],
      );
      return;
    }
    if (result.tooLarge) {
      await this.finish(id, WaCampaignMediaState.TOO_LARGE, {
        size: result.size,
        code: 'too_large',
      });
      return;
    }
    const last = !result.retry || claimed.attempts >= MAX_ATTEMPTS;
    this.logger.warn(`Media ${id} download: ${result.code}`);
    await this.finish(
      id,
      last ? WaCampaignMediaState.FAILED : WaCampaignMediaState.PENDING,
      { code: result.code },
    );
  }

  private async finish(
    id: string,
    state: WaCampaignMediaState,
    extra: { code: string; size?: number | null },
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE wa_media
          SET state = $2::wa_media_state_enum, "error_code" = $3,
              "size_bytes" = COALESCE($4, "size_bytes"), "claimed_at" = NULL
        WHERE id = $1 AND state = 'pending'`,
      [id, state, extra.code.slice(0, 60), extra.size ?? null],
    );
  }
}
