import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Event } from '../../events/entities/event.entity';
import { Guest, GuestRsvp } from '../../guests/entities/guest.entity';
import {
  WebhookProvider,
  WebhookReceipt,
} from '../../payments/entities/webhook-receipt.entity';
import { InboxMediaService, InboundMediaInfo } from '../inbox-media.service';
import { InboxPushService } from '../inbox-push.service';
import {
  InboundDetails,
  WhatsappInbound,
  WhatsappInboundOutcome,
  WhatsappInboundType,
} from '../entities/whatsapp-inbound.entity';
import {
  RSVP_KINDS,
  WhatsappDeliveryStatus,
  WhatsappMessage,
  WhatsappMessageKind,
  WhatsappMessageState,
} from '../entities/whatsapp-message.entity';
import { usedCount } from '../replacements.service';
import { WaCampaignWebhookService } from '../../whatsapp-campaigns/services/whatsapp-webhook.service';
import { BotInbound, WhatsappBotService } from './whatsapp-bot.service';
import { DemoInbound, WhatsappDemoService } from './whatsapp-demo.service';
import {
  apologyKey,
  qrKey,
  RSVP_ACCEPT,
  RSVP_DECLINE,
  WhatsappSenderService,
} from './whatsapp-sender.service';

/** Inbound types the auto-reply menu answers with the menu (D-49); not reactions or system notices. */
const BOT_OTHER_TYPES = new Set([
  'image',
  'audio',
  'video',
  'document',
  'sticker',
  'location',
  'contacts',
]);
const ID_PATTERN = /^[\w.=+/-]{1,128}$/;
const PHONE_DIGITS = /^\d{6,15}$/;
const STATUSES: Record<string, WhatsappDeliveryStatus> = {
  sent: WhatsappDeliveryStatus.SENT,
  delivered: WhatsappDeliveryStatus.DELIVERED,
  read: WhatsappDeliveryStatus.READ,
  failed: WhatsappDeliveryStatus.FAILED,
};

type Json = Record<string, unknown>;
const obj = (value: unknown): Json | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** Unix seconds from Meta, bounded to a sane range; otherwise now. */
const metaTime = (value: unknown): Date => {
  const seconds = Number(str(value));
  const now = Date.now();
  return Number.isFinite(seconds) &&
    Math.abs(seconds * 1000 - now) < 7 * 86_400_000
    ? new Date(seconds * 1000)
    : new Date(now);
};

/** Meta message types that carry a downloadable file. */
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);

const text = (value: unknown, max: number): string | undefined => {
  const s = str(value)?.trim();
  return s ? s.slice(0, max) : undefined;
};

/** D-47: the file of a media message, if it names one. */
export function mediaOf(
  type: string | undefined,
  message: Json | undefined,
): (InboundMediaInfo & { caption?: string }) | null {
  if (!type || !MEDIA_TYPES.has(type)) return null;
  const part = obj(message?.[type]);
  const id = str(part?.id);
  if (!id || !ID_PATTERN.test(id)) return null;
  return {
    metaMediaId: id,
    mimeType: str(part?.mime_type) ?? '',
    fileName: text(part?.filename, 255)?.replace(/[\r\n"\\/]/g, '_') ?? null,
    caption: text(part?.caption, 4096),
  };
}

/** D-47: what a location, contacts card or reaction carries, bounded. */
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
      // No emoji: the guest removed the reaction.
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
 * Meta webhook handling (SP-04, integrations.md). Signature over the raw body; every item is
 * deduplicated in the database, so Meta's retries and out-of-order batches are safe. Payloads,
 * phones and names are never logged.
 */
@Injectable()
export class WhatsappWebhookService {
  private readonly logger = new Logger(WhatsappWebhookService.name);
  private readonly appSecret: string | null;
  private readonly verifyToken: Buffer | null;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(WebhookReceipt)
    private readonly receipts: Repository<WebhookReceipt>,
    @InjectRepository(WhatsappMessage)
    private readonly messages: Repository<WhatsappMessage>,
    private readonly sender: WhatsappSenderService,
    private readonly demo: WhatsappDemoService,
    private readonly bot: WhatsappBotService,
    private readonly media: InboxMediaService,
    private readonly inboxPush: InboxPushService,
    private readonly campaigns: WaCampaignWebhookService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.appSecret = config.get('WHATSAPP_APP_SECRET', { infer: true }) ?? null;
    const token = config.get('WHATSAPP_VERIFY_TOKEN', { infer: true });
    this.verifyToken = token ? Buffer.from(token) : null;
  }

  /** The subscription handshake; false when no verify token is configured. */
  verifyHandshake(mode: unknown, token: unknown): boolean {
    if (mode !== 'subscribe' || typeof token !== 'string' || !this.verifyToken)
      return false;
    const candidate = Buffer.from(token);
    return (
      candidate.length === this.verifyToken.length &&
      timingSafeEqual(candidate, this.verifyToken)
    );
  }

  /** `X-Hub-Signature-256: sha256=<hex HMAC of the raw body with the app secret>`. */
  verifySignature(rawBody: Buffer | undefined, header: unknown): boolean {
    if (!this.appSecret || !rawBody || typeof header !== 'string') return false;
    const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
    if (!match) return false;
    const expected = createHmac('sha256', this.appSecret)
      .update(rawBody)
      .digest();
    const received = Buffer.from(match[1], 'hex');
    return timingSafeEqual(received, expected);
  }

  /** Applies one verified delivery. Throws on a database failure so Meta retries. */
  async handle(body: unknown): Promise<WebhookSummary> {
    const summary: WebhookSummary = { statuses: 0, messages: 0 };
    const kicks: string[] = [];
    const demos: DemoInbound[] = [];
    const bots: BotInbound[] = [];
    const downloads: string[] = [];
    const pushes: string[] = [];
    if (str(obj(body)?.object) !== 'whatsapp_business_account') return summary;

    for (const entry of arr(obj(body)?.entry)) {
      for (const change of arr(obj(entry)?.changes)) {
        if (str(obj(change)?.field) !== 'messages') continue;
        const value = obj(obj(change)?.value);
        for (const status of arr(value?.statuses)) {
          await this.applyStatus(obj(status));
          summary.statuses++;
        }
        for (const message of arr(value?.messages)) {
          const { intentId, demo, mediaId, bot, pushId } =
            await this.applyMessage(obj(message));
          if (intentId) kicks.push(intentId);
          if (pushId) pushes.push(pushId);
          if (mediaId) downloads.push(mediaId);
          if (demo) demos.push(demo);
          if (bot) bots.push(bot);
          summary.messages++;
        }
      }
    }
    // After every commit: send the QR now; the sweeper picks up anything this misses.
    for (const id of kicks)
      void this.sender
        .process(id)
        .catch((error: Error) =>
          this.logger.warn(`QR intent ${id} kick failed: ${error.name}`),
        );
    // The public demo (/try-whatsapp) answers after commit too; it never throws.
    for (const inbound of demos) void this.demo.onInbound(inbound);
    // The auto-reply menu (D-49) too; off unless enabled, never throws, silent during a demo.
    // Then the admins' devices learn of what is still unread (the bot may have answered it).
    for (const inbound of bots)
      void this.bot
        .onInbound(inbound)
        .then(() => this.inboxPush.onInbound(inbound.inboundId));
    for (const id of pushes) void this.inboxPush.onInbound(id);
    // D-47: Meta's media links expire, so fetch the file now; the sweeper retries failures.
    for (const id of downloads) void this.media.download(id);
    // Same app, same signature: the campaign statuses and replies of this number too.
    await this.campaigns
      .forwardVerified(body)
      .catch((error: Error) =>
        this.logger.warn(`Campaign forward failed: ${error.name}`),
      );
    return summary;
  }

  /** Monotonic: `NONE < SENT < DELIVERED < READ`; `FAILED` only from NONE/SENT. */
  private async applyStatus(status: Json | undefined): Promise<void> {
    const id = str(status?.id);
    const next = STATUSES[str(status?.status) ?? ''];
    if (!id || !ID_PATTERN.test(id) || !next) return;
    const at = metaTime(status?.timestamp);
    const code = obj(arr(status?.errors)[0])?.code;

    const dedupeKey = `${id}:${next}`.slice(0, 200);
    await this.receipts
      .createQueryBuilder()
      .insert()
      .values({ provider: WebhookProvider.META, dedupeKey })
      .orIgnore()
      .execute();
    const receipt = await this.receipts.findOneByOrFail({
      provider: WebhookProvider.META,
      dedupeKey,
    });
    if (receipt.processedAt) return;

    const update = this.messages
      .createQueryBuilder()
      .update()
      .where('provider_message_id = :id', { id });
    if (next === WhatsappDeliveryStatus.FAILED) {
      update
        .set({
          deliveryStatus: next,
          failedAt: at,
          lastErrorCode:
            typeof code === 'number' ? `meta_${code}` : 'meta_failed',
        })
        .andWhere('delivery_status IN (:...from)', {
          from: [WhatsappDeliveryStatus.NONE, WhatsappDeliveryStatus.SENT],
        });
    } else {
      update
        .set({
          deliveryStatus: next,
          deliveredAt:
            next === WhatsappDeliveryStatus.SENT
              ? undefined
              : () => 'COALESCE(delivered_at, :at)',
          readAt:
            next === WhatsappDeliveryStatus.READ
              ? () => 'COALESCE(read_at, :at)'
              : undefined,
        })
        // The enum is declared in rank order and FAILED is last, so `<` is the monotonic rule.
        .andWhere('delivery_status < :next::whatsapp_delivery_status', {
          next,
        })
        .setParameter('at', at);
    }
    let result = await update.execute();
    // Not one of ours from the sender: maybe an admin's free-form reply (D-44), same rule.
    if (!result.affected)
      result = await this.db
        .query<[unknown, number]>(
          next === WhatsappDeliveryStatus.FAILED
            ? `UPDATE whatsapp_replies
                SET delivery_status = 'FAILED', failed_at = $2, error_code = $3, updated_at = now()
              WHERE provider_message_id = $1 AND delivery_status IN ('NONE', 'SENT')`
            : `UPDATE whatsapp_replies
                SET delivery_status = $3::whatsapp_delivery_status,
                    delivered_at = CASE WHEN $3 <> 'SENT' THEN COALESCE(delivered_at, $2) ELSE delivered_at END,
                    read_at = CASE WHEN $3 = 'READ' THEN COALESCE(read_at, $2) ELSE read_at END,
                    updated_at = now()
              WHERE provider_message_id = $1 AND delivery_status < $3::whatsapp_delivery_status`,
          [
            id,
            at,
            next === WhatsappDeliveryStatus.FAILED
              ? typeof code === 'number'
                ? `meta_${code}`
                : 'meta_failed'
              : next,
          ],
        )
        .then(([, affected]) => ({ affected, raw: [], generatedMaps: [] }));
    // Meta's failure code is the only way to learn why a message was not delivered,
    // including for messages sent outside the platform (manual tests). Code only, never a payload.
    const errorCode =
      next === WhatsappDeliveryStatus.FAILED
        ? typeof code === 'number'
          ? `meta_${code}`
          : 'meta_failed'
        : null;
    if (errorCode)
      this.logger.warn(
        `WhatsApp delivery failed: ${errorCode} (${result.affected ? 'matched' : 'unmatched'})`,
      );
    await this.receipts.update(receipt.id, {
      processedAt: new Date(),
      outcome: result.affected ? 'applied' : 'no_change',
      errorCode,
    });
  }

  /**
   * One inbound message, recorded and applied in a single transaction: the unique inbound id makes
   * a retried delivery a no-op. Returns a QR intent to send after commit, if one was created, and
   * the message for the public demo when it may belong to one (text or a reply button).
   */
  private async applyMessage(message: Json | undefined): Promise<{
    intentId: string | null;
    demo: DemoInbound | null;
    mediaId: string | null;
    bot: BotInbound | null;
    /** A message for the inbox the bot will not see: announce it to the admins now. */
    pushId: string | null;
  }> {
    const nothing = {
      intentId: null,
      demo: null,
      mediaId: null,
      bot: null,
      pushId: null,
    };
    const providerId = str(message?.id);
    if (!providerId || !ID_PATTERN.test(providerId)) return nothing;
    const fromDigits = str(message?.from);
    const fromPhone =
      fromDigits && PHONE_DIGITS.test(fromDigits) ? `+${fromDigits}` : null;
    const contextId = str(obj(message?.context)?.id);
    const type = str(message?.type);
    const payload =
      type === 'button' ? str(obj(message?.button)?.payload) : undefined;
    // Reply buttons on a free-form message (the public demo); templates use `button` instead.
    const buttonReply =
      type === 'interactive'
        ? obj(obj(message?.interactive)?.button_reply)
        : undefined;
    // D-43: what the guest wrote (or the button label) is kept for the admin replies inbox.
    // D-47: a media message keeps its caption, and a location its name.
    const file = mediaOf(type, message);
    const details = detailsOf(type, message);
    const body =
      type === 'text'
        ? str(obj(message?.text)?.body)
        : type === 'button'
          ? str(obj(message?.button)?.text)
          : type === 'interactive'
            ? str(buttonReply?.title)
            : file?.caption;
    const metaType = type && /^[a-z_]{1,20}$/.test(type) ? type : null;

    return this.db.transaction(async (manager) => {
      const inserted = await manager
        .createQueryBuilder()
        .insert()
        .into(WhatsappInbound)
        .values({
          providerMessageId: providerId,
          contextMessageId:
            contextId && ID_PATTERN.test(contextId) ? contextId : null,
          fromPhone,
          type:
            type === 'button'
              ? WhatsappInboundType.BUTTON
              : type === 'text'
                ? WhatsappInboundType.TEXT
                : WhatsappInboundType.OTHER,
          buttonPayload: payload?.slice(0, 64) ?? null,
          body: body ? body.slice(0, 4096) : null,
          details,
          metaType,
          outcome: WhatsappInboundOutcome.IGNORED,
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const inboundId = (inserted.raw as Array<{ id: string }>)[0]?.id;
      if (!inboundId) return nothing; // already handled

      const reply = await this.applyReply(manager, {
        payload,
        contextId,
        fromPhone,
      });
      const { outcome, intentId } = reply;
      // Not an RSVP: tie it to a guest for the inbox only. An UNMATCHED RSVP stays unattributed.
      const guest = reply.guestId
        ? await manager.findOneBy(Guest, { id: reply.guestId })
        : outcome === WhatsappInboundOutcome.IGNORED
          ? await this.attribute(manager, contextId, fromPhone)
          : null;
      await manager.update(WhatsappInbound, inboundId, {
        outcome,
        guestId: guest?.id ?? null,
        eventId: guest?.eventId ?? null,
      });
      const mediaId = file
        ? await this.media.recordInbound(manager, inboundId, file)
        : null;
      const demo: DemoInbound | null =
        fromPhone && (type === 'text' || buttonReply)
          ? {
              fromPhone,
              text: type === 'text' ? body : undefined,
              buttonId: str(buttonReply?.id),
            }
          : null;
      // Not an RSVP button (those have their own flow): free text, our reply buttons, media.
      const botKind: BotInbound['kind'] | null =
        type === 'text'
          ? 'text'
          : buttonReply
            ? 'button'
            : metaType && BOT_OTHER_TYPES.has(metaType)
              ? 'other'
              : null;
      const bot: BotInbound | null =
        fromPhone && botKind
          ? {
              inboundId,
              fromPhone,
              kind: botKind,
              buttonId: str(buttonReply?.id),
            }
          : null;
      // RSVP buttons never count as unread (D-45); the bot's messages are announced after it ran.
      const pushId = type !== 'button' && fromPhone && !bot ? inboundId : null;
      return { intentId, demo, mediaId, bot, pushId };
    });
  }

  /**
   * The guest a non-RSVP message comes from: the guest of the message it quotes, else the live
   * guest this number most recently received a message as. The phone must match either way.
   */
  private async attribute(
    manager: EntityManager,
    contextId: string | undefined,
    fromPhone: string | null,
  ): Promise<Guest | null> {
    if (!fromPhone) return null;
    if (contextId) {
      const quoted = await manager.findOneBy(WhatsappMessage, {
        providerMessageId: contextId,
      });
      if (quoted) {
        const guest = await manager.findOneBy(Guest, { id: quoted.guestId });
        if (guest && !guest.deletedAt && guest.phone === fromPhone)
          return guest;
      }
    }
    return manager
      .getRepository(Guest)
      .createQueryBuilder('g')
      .innerJoin(WhatsappMessage, 'm', 'm.guestId = g.id')
      .where('g.phone = :phone AND g.deletedAt IS NULL', { phone: fromPhone })
      .andWhere('m.providerMessageId IS NOT NULL')
      .orderBy('m.sentAt', 'DESC', 'NULLS LAST')
      .addOrderBy('m.createdAt', 'DESC')
      .getOne();
  }

  private async applyReply(
    manager: EntityManager,
    reply: {
      payload: string | undefined;
      contextId: string | undefined;
      fromPhone: string | null;
    },
  ): Promise<{
    outcome: WhatsappInboundOutcome;
    guestId: string | null;
    intentId: string | null;
  }> {
    const none = { guestId: null, intentId: null };
    if (reply.payload !== RSVP_ACCEPT && reply.payload !== RSVP_DECLINE)
      return { outcome: WhatsappInboundOutcome.IGNORED, ...none };
    if (!reply.contextId || !reply.fromPhone)
      return { outcome: WhatsappInboundOutcome.UNMATCHED, ...none };

    // The reply must answer one of our invitations or follow-ups, from the number it was sent to.
    const answered = await manager.findOneBy(WhatsappMessage, {
      providerMessageId: reply.contextId,
      kind: In(RSVP_KINDS),
    });
    if (!answered)
      return { outcome: WhatsappInboundOutcome.UNMATCHED, ...none };
    // Event before guest, the order replacements use: D-53 counts vacant invitations under it.
    const event = await manager.findOneOrFail(Event, {
      where: { id: answered.eventId },
      lock: { mode: 'pessimistic_write' },
    });
    const guest = await manager
      .getRepository(Guest)
      .createQueryBuilder('g')
      .setLock('pessimistic_write')
      .where('g.id = :id', { id: answered.guestId })
      .getOne();
    if (!guest || guest.deletedAt || guest.phone !== reply.fromPhone)
      return { outcome: WhatsappInboundOutcome.UNMATCHED, ...none };

    const matched = { guestId: guest.id, intentId: null };
    if (event.startsAt <= new Date())
      return { outcome: WhatsappInboundOutcome.AFTER_EVENT, ...matched };

    if (reply.payload === RSVP_DECLINE) {
      if (guest.rsvpLocked)
        return { outcome: WhatsappInboundOutcome.LOCKED, ...matched };
      if (guest.rsvp !== GuestRsvp.DECLINED)
        await manager.update(Guest, guest.id, {
          rsvp: GuestRsvp.DECLINED,
          rsvpAt: new Date(),
          qrTokenHash: null, // a declined guest's QR no longer admits anyone
        });
      // Nothing more for this guest: no QR, no reminder, no follow-up (SP-07).
      await manager.update(
        WhatsappMessage,
        {
          guestId: guest.id,
          kind: In([
            WhatsappMessageKind.QR,
            WhatsappMessageKind.QR_TEMPLATE,
            WhatsappMessageKind.FOLLOW_UP_1,
            WhatsappMessageKind.FOLLOW_UP_2,
            WhatsappMessageKind.REMINDER_1,
            WhatsappMessageKind.REMINDER_FINAL,
          ]),
          state: WhatsappMessageState.QUEUED,
        },
        { state: WhatsappMessageState.CANCELLED, lastErrorCode: 'declined' },
      );
      // M03 once per guest, ever; sent after the commit like the QR.
      const apology = await manager
        .createQueryBuilder()
        .insert()
        .into(WhatsappMessage)
        .values({
          eventId: guest.eventId,
          guestId: guest.id,
          kind: WhatsappMessageKind.APOLOGY,
          logicalKey: apologyKey(guest.id),
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const apologyId = (apology.raw as Array<{ id: string }>)[0]?.id ?? null;
      return {
        outcome: WhatsappInboundOutcome.APPLIED,
        guestId: guest.id,
        intentId: apologyId,
      };
    }

    // D-53: after the close, or a replaced guest with no vacant invitation, an admin decides.
    if (guest.rsvp !== GuestRsvp.ACCEPTED) {
      if (event.rsvpClosesAt && event.rsvpClosesAt <= new Date())
        return { outcome: WhatsappInboundOutcome.REVIEW, ...matched };
      if (guest.rsvpLocked) {
        if (event.extraMargin - (await usedCount(manager, event.id)) <= 0)
          return { outcome: WhatsappInboundOutcome.REVIEW, ...matched };
        // Uses one vacant invitation; a later decline is applied again.
        await manager.update(Guest, guest.id, {
          rsvpLocked: false,
          reinstatedAt: new Date(),
        });
      }
    }
    await manager.update(
      WhatsappMessage,
      {
        guestId: guest.id,
        kind: In([
          WhatsappMessageKind.FOLLOW_UP_1,
          WhatsappMessageKind.FOLLOW_UP_2,
          WhatsappMessageKind.APOLOGY,
        ]),
        state: WhatsappMessageState.QUEUED,
      },
      { state: WhatsappMessageState.CANCELLED, lastErrorCode: 'accepted' },
    );

    if (guest.rsvp !== GuestRsvp.ACCEPTED)
      await manager.update(Guest, guest.id, {
        rsvp: GuestRsvp.ACCEPTED,
        rsvpAt: new Date(),
      });
    const latest = await manager.findOne(WhatsappMessage, {
      where: {
        guestId: guest.id,
        kind: In([WhatsappMessageKind.QR, WhatsappMessageKind.QR_TEMPLATE]),
      },
      order: { qrVersion: 'DESC' },
    });
    // A QR is on its way, or a valid one was sent (or may have been): nothing new.
    if (
      latest &&
      (latest.state === WhatsappMessageState.QUEUED ||
        latest.state === WhatsappMessageState.SENDING ||
        (guest.qrTokenHash &&
          (latest.state === WhatsappMessageState.SENT ||
            latest.state === WhatsappMessageState.UNKNOWN)))
    )
      return { outcome: WhatsappInboundOutcome.APPLIED, ...matched };

    // After a decline, a failure or a cancellation: a new version, so a new token.
    const qrVersion = Math.max(guest.qrVersion, latest?.qrVersion ?? 0) + 1;
    await manager
      .createQueryBuilder()
      .insert()
      .into(WhatsappMessage)
      .values({
        eventId: guest.eventId,
        guestId: guest.id,
        kind: WhatsappMessageKind.QR,
        logicalKey: qrKey(guest.id, qrVersion),
        qrVersion,
      })
      .orIgnore()
      .execute();
    const intent = await manager.findOneByOrFail(WhatsappMessage, {
      logicalKey: qrKey(guest.id, qrVersion),
    });
    return {
      outcome: WhatsappInboundOutcome.APPLIED,
      guestId: guest.id,
      intentId: intent.state === WhatsappMessageState.QUEUED ? intent.id : null,
    };
  }
}
