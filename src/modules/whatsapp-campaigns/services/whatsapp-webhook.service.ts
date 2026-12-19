import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { I18nUnauthorizedException } from '../support/errors';
import { OPT_OUT_KEYWORDS } from '../constants/whatsapp.constants';
import { WaCampaignAccount } from '../entities/whatsapp-account.entity';
import {
  InboundDetails,
  WaCampaignInbound,
} from '../entities/whatsapp-inbound.entity';
import { WaCampaignInboundType, WaCampaignOptOutReason } from '../enums';
import { WaCampaignAccountsService } from './whatsapp-accounts.service';
import { META_STOPPED_CODE } from './whatsapp-campaign-sender.service';
import { WaCampaignInboxPushService } from './whatsapp-inbox-push.service';
import {
  InboundMediaInfo,
  WaCampaignMediaService,
} from './whatsapp-media.service';
import { WaCampaignOptOutsService } from './whatsapp-opt-outs.service';

const ID_PATTERN = /^[\w.=+/-]{1,128}$/;
/** Meta media ids are numeric; anything else never reaches a URL. */
const MEDIA_ID_PATTERN = /^\d{1,32}$/;
const PHONE_DIGITS = /^\d{6,15}$/;
const STATUSES = new Set(['sent', 'delivered', 'read', 'failed']);
/** Meta message types that carry a downloadable file. */
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);

type Json = Record<string, unknown>;
const obj = (value: unknown): Json | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;
const text = (value: unknown, max: number): string | undefined => {
  const s = str(value)?.trim();
  return s ? s.slice(0, max) : undefined;
};

/** Unix seconds from Meta, bounded to a sane range; otherwise now. */
const metaTime = (value: unknown): Date => {
  const seconds = Number(str(value));
  const now = Date.now();
  return Number.isFinite(seconds) &&
    Math.abs(seconds * 1000 - now) < 7 * 86_400_000
    ? new Date(seconds * 1000)
    : new Date(now);
};

/** Lower case, one alif, no diacritics, punctuation or extra spaces. */
export const normalizeKeyword = (value: string) =>
  value
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const KEYWORDS = new Set(OPT_OUT_KEYWORDS.map(normalizeKeyword));

/** True for "STOP", "إيقاف", a "Stop promotions" button… (exact match only). */
export const isOptOutText = (value: string | undefined | null) =>
  !!value && KEYWORDS.has(normalizeKeyword(value));

/** The file of a media message, if it names one. */
export function mediaOf(
  type: string | undefined,
  message: Json | undefined,
): (InboundMediaInfo & { caption?: string }) | null {
  if (!type || !MEDIA_TYPES.has(type)) return null;
  const part = obj(message?.[type]);
  const id = str(part?.id);
  if (!id || !MEDIA_ID_PATTERN.test(id)) return null;
  return {
    metaMediaId: id,
    mimeType: str(part?.mime_type) ?? '',
    fileName: text(part?.filename, 255)?.replace(/[\r\n"\\/]/g, '_') ?? null,
    caption: text(part?.caption, 4096),
  };
}

/** What a location, contacts card or reaction carries, bounded. */
export function detailsOf(
  type: string | undefined,
  message: Json | undefined,
): InboundDetails | null {
  if (type === 'location') {
    const loc = obj(message?.location);
    const latitude = Number(loc?.latitude);
    const longitude = Number(loc?.longitude);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      return null;
    return {
      kind: 'location',
      latitude,
      longitude,
      name: text(loc?.name, 200),
      address: text(loc?.address, 500),
    };
  }
  if (type === 'contacts') {
    const contacts = arr(message?.contacts)
      .slice(0, 10)
      .map((c) => ({
        name: text(obj(obj(c)?.name)?.formatted_name, 200) ?? '',
        phones: arr(obj(c)?.phones)
          .slice(0, 5)
          .map((p) => text(obj(p)?.phone, 30))
          .filter((p): p is string => !!p),
      }));
    return contacts.length ? { kind: 'contacts', contacts } : null;
  }
  if (type === 'reaction') {
    const reaction = obj(message?.reaction);
    const messageId = str(reaction?.message_id);
    return {
      kind: 'reaction',
      emoji: text(reaction?.emoji, 16) ?? null,
      messageId: messageId && ID_PATTERN.test(messageId) ? messageId : null,
    };
  }
  return null;
}

export interface WebhookSummary {
  statuses: number;
  messages: number;
}

/**
 * Meta webhooks for every connected number. The signature is checked with
 * the app secret of the number the delivery is for; items of any other
 * number are ignored. Every write is idempotent, so retries and
 * out-of-order batches are safe. Payloads, phones and names are never logged.
 */
@Injectable()
export class WaCampaignWebhookService {
  private readonly logger = new Logger(WaCampaignWebhookService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly accounts: WaCampaignAccountsService,
    private readonly media: WaCampaignMediaService,
    private readonly optOuts: WaCampaignOptOutsService,
    private readonly inboxPush: WaCampaignInboxPushService,
  ) {}

  /** The subscription handshake: the token must belong to a connected number. */
  async verifyHandshake(mode: unknown, token: unknown): Promise<boolean> {
    if (mode !== 'subscribe' || typeof token !== 'string' || !token)
      return false;
    if (token.length > 200) return false;
    return !!(await this.accounts.findByVerifyToken(token));
  }

  /**
   * Called by the invitations webhook after Meta's signature was checked with the
   * same app secret: applies statuses and replies of the connected numbers.
   */
  async forwardVerified(body: unknown): Promise<void> {
    if (str(obj(body)?.object) !== 'whatsapp_business_account') return;
    const changes = arr(obj(body)?.entry).flatMap((entry) =>
      arr(obj(entry)?.changes)
        .map((change) => obj(change))
        .filter((change) => str(change?.field) === 'messages')
        .map((change) => obj(change?.value)),
    );
    const trusted = new Map<string, WaCampaignAccount>();
    for (const value of changes) {
      const id = str(obj(value?.metadata)?.phone_number_id);
      if (!id || trusted.has(id)) continue;
      const account = await this.accounts.findByPhoneNumberId(id);
      if (account) trusted.set(id, account);
    }
    if (trusted.size === 0) return;
    await this.apply(changes, trusted, { statuses: 0, messages: 0 });
  }

  /** Verifies and applies one delivery. Throws on a database failure so Meta retries. */
  async handle(
    rawBody: Buffer | undefined,
    signature: unknown,
    body: unknown,
  ): Promise<WebhookSummary> {
    const summary: WebhookSummary = { statuses: 0, messages: 0 };
    if (str(obj(body)?.object) !== 'whatsapp_business_account') return summary;

    const changes = arr(obj(body)?.entry).flatMap((entry) =>
      arr(obj(entry)?.changes)
        .map((change) => obj(change))
        .filter((change) => str(change?.field) === 'messages')
        .map((change) => obj(change?.value)),
    );
    const numberIds = [
      ...new Set(
        changes
          .map((value) => str(obj(value?.metadata)?.phone_number_id))
          .filter((id): id is string => !!id && /^\d{5,32}$/.test(id)),
      ),
    ];
    const trusted = new Map<string, WaCampaignAccount>();
    for (const id of numberIds) {
      const account = await this.accounts.findByPhoneNumberId(id);
      const secret = account ? this.accounts.appSecretOf(account) : null;
      if (account && secret && validSignature(secret, rawBody, signature))
        trusted.set(id, account);
    }
    // Nothing for a number we know, signed by its app: refuse the delivery.
    if (numberIds.length > 0 && trusted.size === 0) {
      throw new I18nUnauthorizedException(
        'whatsapp.campaigns.webhook_signature',
      );
    }

    return this.apply(changes, trusted, summary);
  }

  /** Applies the changes of trusted numbers; shared by both webhook routes. */
  private async apply(
    changes: ReturnType<typeof obj>[],
    trusted: Map<string, WaCampaignAccount>,
    summary: WebhookSummary,
  ): Promise<WebhookSummary> {
    const downloads: string[] = [];
    const pushes: string[] = [];
    for (const value of changes) {
      const account = trusted.get(
        str(obj(value?.metadata)?.phone_number_id) ?? '',
      );
      if (!account) continue;
      const names = new Map<string, string>();
      for (const contact of arr(value?.contacts)) {
        const waId = str(obj(contact)?.wa_id);
        const name = text(obj(obj(contact)?.profile)?.name, 200);
        if (waId && name) names.set(waId, name);
      }
      for (const status of arr(value?.statuses)) {
        await this.applyStatus(account, obj(status));
        summary.statuses++;
      }
      for (const message of arr(value?.messages)) {
        const result = await this.applyMessage(account, obj(message), names);
        if (result.mediaId) downloads.push(result.mediaId);
        if (result.inboundId) pushes.push(result.inboundId);
        summary.messages++;
      }
    }
    for (const account of trusted.values()) {
      await this.accounts.touchWebhook(account.id).catch(() => undefined);
    }
    // After commit: Meta's media links expire, so fetch the files now (a timer retries).
    for (const id of downloads) void this.media.download(id);
    for (const id of pushes) void this.inboxPush.onInbound(id);
    return summary;
  }

  /** Monotonic: none < sent < delivered < read; failed only from none/sent. */
  private async applyStatus(
    account: WaCampaignAccount,
    status: Json | undefined,
  ): Promise<void> {
    const id = str(status?.id);
    const next = str(status?.status) ?? '';
    if (!id || !ID_PATTERN.test(id) || !STATUSES.has(next)) return;
    const at = metaTime(status?.timestamp);
    const rawCode = obj(arr(status?.errors)[0])?.code;
    const errorCode =
      next === 'failed'
        ? typeof rawCode === 'number'
          ? `meta_${rawCode}`
          : 'meta_failed'
        : null;

    const [, matched] = await this.dataSource.query<[unknown, number]>(
      next === 'failed'
        ? `UPDATE wa_campaign_recipients
              SET "delivery_status" = 'failed', "failed_at" = $2, "last_error" = $3, "updated_at" = now()
            WHERE "provider_message_id" = $1 AND "delivery_status" IN ('none', 'sent')`
        : `UPDATE wa_campaign_recipients
              SET "delivery_status" = $3::wa_delivery_status_enum,
                  "delivered_at" = CASE WHEN $3 <> 'sent' THEN COALESCE("delivered_at", $2) ELSE "delivered_at" END,
                  "read_at" = CASE WHEN $3 = 'read' THEN COALESCE("read_at", $2) ELSE "read_at" END,
                  "updated_at" = now()
            WHERE "provider_message_id" = $1 AND "delivery_status" < $3::wa_delivery_status_enum`,
      [id, at, next === 'failed' ? errorCode : next],
    );
    if (matched) {
      if (errorCode === META_STOPPED_CODE) await this.optOutRecipient(id);
      return;
    }
    // Not a campaign message: maybe an inbox send, same rule.
    await this.dataSource.query(
      next === 'failed'
        ? `UPDATE wa_replies
              SET "delivery_status" = 'failed', "failed_at" = $2, "error_code" = $3, "updated_at" = now()
            WHERE "provider_message_id" = $1 AND "account_id" = $4
              AND "delivery_status" IN ('none', 'sent')`
        : `UPDATE wa_replies
              SET "delivery_status" = $3::wa_delivery_status_enum,
                  "delivered_at" = CASE WHEN $3 <> 'sent' THEN COALESCE("delivered_at", $2) ELSE "delivered_at" END,
                  "read_at" = CASE WHEN $3 = 'read' THEN COALESCE("read_at", $2) ELSE "read_at" END,
                  "updated_at" = now()
            WHERE "provider_message_id" = $1 AND "account_id" = $4
              AND "delivery_status" < $3::wa_delivery_status_enum`,
      [id, at, next === 'failed' ? errorCode : next, account.id],
    );
    if (errorCode) this.logger.warn(`WhatsApp delivery failed: ${errorCode}`);
  }

  /**
   * One inbound message, recorded in a single transaction; the unique
   * provider id makes a retried delivery a no-op.
   */
  private async applyMessage(
    account: WaCampaignAccount,
    message: Json | undefined,
    names: Map<string, string>,
  ): Promise<{ inboundId: string | null; mediaId: string | null }> {
    const nothing = { inboundId: null, mediaId: null };
    const providerId = str(message?.id);
    if (!providerId || !ID_PATTERN.test(providerId)) return nothing;
    const fromDigits = str(message?.from);
    if (!fromDigits || !PHONE_DIGITS.test(fromDigits)) return nothing;
    const fromPhone = `+${fromDigits}`;
    const contextId = str(obj(message?.context)?.id);
    const type = str(message?.type);
    const button = type === 'button' ? obj(message?.button) : undefined;
    const buttonReply =
      type === 'interactive'
        ? obj(obj(message?.interactive)?.button_reply)
        : undefined;
    const file = mediaOf(type, message);
    const details = detailsOf(type, message);
    const body =
      type === 'text'
        ? str(obj(message?.text)?.body)
        : button
          ? str(button.text)
          : buttonReply
            ? str(buttonReply.title)
            : file?.caption;
    const payload = button ? str(button.payload) : str(buttonReply?.id);
    const metaType = type && /^[a-z_]{1,20}$/.test(type) ? type : null;
    const context = contextId && ID_PATTERN.test(contextId) ? contextId : null;

    return this.dataSource.transaction(async (manager) => {
      // The campaign message this answers, when the customer used reply or a button.
      const recipient = context
        ? (
            await manager.query<{ id: string; campaignId: string }[]>(
              `SELECT r.id, r."campaign_id" FROM wa_campaign_recipients r
                 JOIN wa_campaigns c ON c.id = r."campaign_id"
                WHERE r."provider_message_id" = $1 AND r.phone = $2
                  AND c."workspace_id" IS NOT DISTINCT FROM $3`,
              [context, fromPhone, account.workspaceId],
            )
          )[0]
        : undefined;

      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(WaCampaignInbound)
        .values({
          accountId: account.id,
          providerMessageId: providerId,
          contextMessageId: context,
          fromPhone,
          profileName: names.get(fromDigits) ?? null,
          type:
            type === 'text'
              ? WaCampaignInboundType.TEXT
              : button || buttonReply
                ? WaCampaignInboundType.BUTTON
                : WaCampaignInboundType.OTHER,
          metaType,
          body: body ? body.slice(0, 4096) : null,
          buttonPayload: payload?.slice(0, 128) ?? null,
          details,
          campaignId: recipient?.campaignId ?? null,
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const inboundId = (inserted.raw as Array<{ id: string }>)[0]?.id;
      if (!inboundId) return nothing; // already handled

      if (recipient) {
        await manager.query(
          `UPDATE wa_campaign_recipients SET "replied_at" = now(), "updated_at" = now()
            WHERE id = $1 AND "replied_at" IS NULL`,
          [recipient.id],
        );
      }
      const stopButton =
        (button || buttonReply) &&
        (isOptOutText(body) || isOptOutText(payload));
      if (stopButton || (type === 'text' && isOptOutText(body))) {
        await this.optOut(
          manager,
          account.workspaceId,
          fromPhone,
          stopButton
            ? WaCampaignOptOutReason.BUTTON
            : WaCampaignOptOutReason.KEYWORD,
          recipient?.campaignId ?? null,
        );
      }
      const mediaId = file
        ? await this.media.recordInbound(manager, account.id, inboundId, file)
        : null;
      return { inboundId, mediaId };
    });
  }

  private async optOut(
    manager: EntityManager,
    workspaceId: string | null,
    phone: string,
    reason: WaCampaignOptOutReason,
    campaignId: string | null,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO wa_opt_outs ("workspace_id", phone, reason, "campaign_id")
       SELECT $1::uuid, $2::varchar, $3::wa_opt_outs_reason_enum, $4::uuid
        WHERE NOT EXISTS (
          SELECT 1 FROM wa_opt_outs
           WHERE phone = $2::varchar AND "workspace_id" IS NOT DISTINCT FROM $1::uuid)
        ON CONFLICT DO NOTHING`,
      [workspaceId, phone, reason, campaignId],
    );
  }

  private async optOutRecipient(providerMessageId: string): Promise<void> {
    const [row] = await this.dataSource.query<
      { phone: string; campaignId: string; workspaceId: string | null }[]
    >(
      `SELECT r.phone, r."campaign_id", c."workspace_id" FROM wa_campaign_recipients r
         JOIN wa_campaigns c ON c.id = r."campaign_id"
        WHERE r."provider_message_id" = $1`,
      [providerMessageId],
    );
    if (row) {
      await this.optOuts.optOut(
        row.phone,
        row.workspaceId,
        WaCampaignOptOutReason.META_STOPPED,
        row.campaignId,
      );
    }
  }
}

/** `X-Hub-Signature-256: sha256=<hex HMAC of the raw body with the app secret>`. */
export function validSignature(
  appSecret: string,
  rawBody: Buffer | undefined,
  header: unknown,
): boolean {
  if (!rawBody || typeof header !== 'string') return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(match[1], 'hex'), expected);
}
