import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  I18nBadRequestException,
  I18nNotFoundException,
} from '../support/errors';
import {
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
  REPLY_WINDOW_MS,
} from '../constants/whatsapp.constants';
import {
  ConversationDetail,
  ConversationsQueryDto,
  ConversationView,
  InboxMessageView,
  InboxTemplateView,
  SendAttachmentDto,
  SendReplyDto,
  SendTemplateDto,
} from '../dto/whatsapp-inbox.dto';
import { WaCampaignAccount } from '../entities/whatsapp-account.entity';
import type { WaCampaignBodyParameter } from '../entities/whatsapp-campaign.entity';
import type { InboundDetails } from '../entities/whatsapp-inbound.entity';
import {
  ReplyMessageType,
  WaCampaignReply,
} from '../entities/whatsapp-reply.entity';
import { WaCampaignMediaState, WaCampaignReplyState } from '../enums';
import { normalizeWaCampaignPhone } from '../utils/excel-phone-parser';
import { detectImageType, isPdf } from '../utils/file-type';
import {
  fillVariables,
  inboxSendable,
  parameterValid,
  variableCount,
} from '../utils/template-rules';
import {
  WaCampaignAccountsService,
  WaCampaignScope,
} from './whatsapp-accounts.service';
import { resolveParameters } from './whatsapp-campaigns.service';
import { SendOutcome } from './whatsapp-graph.client';
import { WaCampaignMediaService } from './whatsapp-media.service';
import { WaCampaignTemplatesService } from './whatsapp-templates.service';

/** Meta: "more than 24 hours have passed since the customer last replied". */
const META_WINDOW_CLOSED = 'meta_131047';
const CONVERSATION_ID = /^\d{6,15}$/;

const failure = (code: string | null) =>
  new I18nBadRequestException(
    code === META_WINDOW_CLOSED
      ? 'whatsapp.campaigns.window_closed'
      : 'whatsapp.campaigns.reply_failed',
    { reason: code ?? '' },
  );

/**
 * Inbound and inbox messages of one account: what the conversation list is
 * built from. `$1` is the account id.
 */
const LIST_SQL = `
  SELECT i.id, i."from_phone" AS phone, 'in' AS direction, i."meta_type" AS meta_type,
         i.body, i."received_at" AS at
    FROM wa_inbound i WHERE i."account_id" = $1
  UNION ALL
  SELECT r.id, r."to_phone", 'out', r."message_type", r.body, r."created_at"
    FROM wa_replies r WHERE r."account_id" = $1`;

/**
 * Every message of one number: inbound, inbox sends and campaign messages.
 * `$1` account id, `$2` the sender scope (workspace id or null), `$3` phone.
 */
const THREAD_SQL = `
  SELECT i.id, 'in' AS direction, 'inbound' AS kind, i."meta_type" AS meta_type, i.body,
         i."button_payload" AS button_payload, NULL AS state, NULL AS delivery_status,
         NULL AS error_code, NULL AS sent_by_user_id, i."received_at" AS at, i.details,
         NULL AS template_name, NULL AS template_category, i."campaign_id" AS campaign_id,
         NULL::jsonb AS variables, NULL AS recipient_name
    FROM wa_inbound i WHERE i."account_id" = $1 AND i."from_phone" = $3
  UNION ALL
  SELECT r.id, 'out', 'reply', r."message_type", r.body, NULL, r.state::text,
         r."delivery_status"::text, r."error_code", r."sent_by_user_id", r."created_at", NULL,
         r."template_name", r."template_category", NULL, NULL, NULL
    FROM wa_replies r WHERE r."account_id" = $1 AND r."to_phone" = $3
  UNION ALL
  SELECT p.id, 'out', 'campaign', 'template', NULL, NULL, p.status::text,
         p."delivery_status"::text, p."last_error", NULL, COALESCE(p."sent_at", p."updated_at"),
         NULL, c."template_name", c."template_category", c.id, p.variables, p.name
    FROM wa_campaign_recipients p
    JOIN wa_campaigns c ON c.id = p."campaign_id"
   WHERE c."workspace_id" IS NOT DISTINCT FROM $2 AND p.phone = $3
     AND p.status IN ('sent', 'unknown')`;

/** Customer messages nobody has read yet. Button taps count too: they are answers. */
const UNREAD = `"seen_at" IS NULL`;

interface LastRow {
  phone: string;
  direction: 'in' | 'out';
  meta_type: string | null;
  body: string | null;
  at: Date;
  unread: string;
  last_in: Date | null;
}

interface MessageRow {
  id: string;
  direction: 'in' | 'out';
  kind: InboxMessageView['kind'];
  meta_type: string | null;
  body: string | null;
  button_payload: string | null;
  state: InboxMessageView['state'];
  delivery_status: InboxMessageView['deliveryStatus'];
  error_code: string | null;
  sent_by_name: string | null;
  at: Date;
  details: InboundDetails | null;
  template_name: string | null;
  template_category: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  campaign_header: string | null;
  campaign_body: string | null;
  campaign_footer: string | null;
  campaign_parameters: WaCampaignBodyParameter[] | null;
  variables: Record<string, string> | null;
  recipient_name: string | null;
  media_id: string | null;
  media_state: WaCampaignMediaState | null;
  media_mime: string | null;
  media_file_name: string | null;
  media_size: number | null;
}

export interface InboxUpload {
  buffer: Buffer;
  originalname?: string;
}

/**
 * The WhatsApp inbox: one conversation per number. People read what
 * customers sent and reply inside Meta's 24 h window with text, an image or
 * a PDF, or send an approved template at any time, also to a number that
 * never wrote. Every send happens once per `requestId` and is never retried.
 */
@Injectable()
export class WaCampaignInboxService {
  private readonly logger = new Logger(WaCampaignInboxService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly accounts: WaCampaignAccountsService,
    private readonly templatesService: WaCampaignTemplatesService,
    private readonly media: WaCampaignMediaService,
  ) {}

  /** The scope's account; the inbox stays readable even when Meta rejects it later. */
  async account(scope: WaCampaignScope): Promise<WaCampaignAccount> {
    const account = await this.accounts.find(scope);
    if (!account) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.account_not_configured',
      );
    }
    return account;
  }

  async conversations(
    scope: WaCampaignScope,
    { page = 1, limit = 20, unread, search }: ConversationsQueryDto,
  ) {
    const account = await this.account(scope);
    const params: unknown[] = [account.id];
    const where: string[] = [];
    if (unread) where.push('l.unread > 0');
    if (search) {
      params.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`);
      const name = `$${params.length}`;
      const byName = `EXISTS (SELECT 1 FROM wa_inbound n
         WHERE n."account_id" = $1 AND n."from_phone" = l.phone AND n."profile_name" ILIKE ${name})`;
      const digits = search
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/\D/g, '')
        .replace(/^0(?=5)/, '966');
      if (digits) {
        params.push(`%${digits}%`);
        where.push(`(l.phone LIKE $${params.length} OR ${byName})`);
      } else {
        where.push(byName);
      }
    }
    const base = `
      WITH m AS (${LIST_SQL}),
      l AS (
        SELECT DISTINCT ON (m.phone) m.phone, m.direction, m.meta_type, m.body, m.at,
               (SELECT count(*) FROM wa_inbound u
                 WHERE u."account_id" = $1 AND u."from_phone" = m.phone AND u.${UNREAD}) AS unread,
               (SELECT max(i."received_at") FROM wa_inbound i
                 WHERE i."account_id" = $1 AND i."from_phone" = m.phone) AS last_in
          FROM m
         ORDER BY m.phone, m.at DESC, m.id DESC)
      SELECT * FROM l ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
    const [{ total }] = await this.dataSource.query<{ total: string }[]>(
      `SELECT count(*) AS total FROM (${base}) t`,
      params,
    );
    const rows = await this.dataSource.query<LastRow[]>(
      `${base} ORDER BY at DESC, phone LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    const contacts = await this.contacts(
      account,
      rows.map((r) => r.phone),
    );
    return {
      items: rows.map((r) => this.toConversation(r, contacts.get(r.phone))),
      meta: meta(Number(total), page, limit),
    };
  }

  /** The conversation header and one page of its messages, newest first. */
  async conversation(
    scope: WaCampaignScope,
    id: string,
    page = 1,
    limit = 30,
  ): Promise<ConversationDetail> {
    const account = await this.account(scope);
    const phone = toPhone(id);
    const header = await this.header(account, phone);
    const params = [account.id, account.workspaceId, phone];
    const [{ total }] = await this.dataSource.query<{ total: string }[]>(
      `SELECT count(*) AS total FROM (${THREAD_SQL}) m`,
      params,
    );
    const rows = await this.dataSource.query<MessageRow[]>(
      `${this.messageRowsSql()}
        ORDER BY m.at DESC, m.id DESC
        LIMIT $4 OFFSET $5`,
      [...params, limit, (page - 1) * limit],
    );
    return {
      conversation: header,
      messages: rows.map(toMessageView),
      meta: meta(Number(total), page, limit),
    };
  }

  async markSeen(scope: WaCampaignScope, id: string): Promise<void> {
    const account = await this.account(scope);
    await this.dataSource.query(
      `UPDATE wa_inbound SET "seen_at" = now()
        WHERE "account_id" = $1 AND "from_phone" = $2 AND ${UNREAD}`,
      [account.id, toPhone(id)],
    );
  }

  /** Conversations with at least one unread message (sidebar badge). */
  async unreadCount(scope: WaCampaignScope): Promise<number> {
    const account = await this.accounts.find(scope);
    if (!account) return 0;
    const [{ count }] = await this.dataSource.query<{ count: string }[]>(
      `SELECT count(DISTINCT "from_phone") AS count FROM wa_inbound
        WHERE "account_id" = $1 AND ${UNREAD}`,
      [account.id],
    );
    return Number(count);
  }

  /** Approved templates the inbox can send, as Meta reports them now. */
  async templates(scope: WaCampaignScope): Promise<InboxTemplateView[]> {
    const account = await this.accounts.getReady(scope);
    const templates = (await this.templatesService.fetch(account)).filter(
      inboxSendable,
    );
    return templates
      .map((t) => ({
        name: t.name,
        language: t.language,
        category: t.category,
        headerText: t.headerText ?? null,
        body: t.body ?? '',
        footer: t.footer ?? null,
        buttons: t.buttons,
        variables: variableCount(t.body),
      }))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) || a.language.localeCompare(b.language),
      );
  }

  /** One free-form text inside the window. */
  async send(
    scope: WaCampaignScope,
    actorUserId: string,
    id: string,
    dto: SendReplyDto,
  ): Promise<InboxMessageView> {
    const account = await this.accounts.getReady(scope);
    const phone = toPhone(id);
    const earlier = await this.earlier(account, phone, dto.requestId);
    if (earlier) return earlier;
    await this.openWindow(account, phone);
    const api = this.accounts.apiFor(account);
    return this.deliver(account, actorUserId, phone, {
      requestId: dto.requestId,
      messageType: 'text',
      body: dto.text,
      send: () => api.sendText(phone, dto.text),
    });
  }

  /** One image (JPEG, PNG) or PDF inside the window, with an optional caption. */
  async sendAttachment(
    scope: WaCampaignScope,
    actorUserId: string,
    id: string,
    dto: SendAttachmentDto,
    file: InboxUpload | undefined,
  ): Promise<InboxMessageView> {
    const account = await this.accounts.getReady(scope);
    const phone = toPhone(id);
    const earlier = await this.earlier(account, phone, dto.requestId);
    if (earlier) return earlier;
    if (!file?.buffer?.length) {
      throw new I18nBadRequestException('whatsapp.campaigns.file_invalid');
    }
    const image = detectImageType(file.buffer);
    const pdf = isPdf(file.buffer);
    if (!image && !pdf) {
      throw new I18nBadRequestException('whatsapp.campaigns.file_invalid');
    }
    if (file.buffer.length > (pdf ? MAX_DOCUMENT_BYTES : MAX_IMAGE_BYTES)) {
      throw new I18nBadRequestException('whatsapp.campaigns.file_too_large');
    }
    await this.openWindow(account, phone);

    const api = this.accounts.apiFor(account);
    const mimeType = pdf ? 'application/pdf' : image!;
    const fileName = safeFileName(file.originalname, pdf);
    const caption = dto.caption || undefined;
    return this.deliver(account, actorUserId, phone, {
      requestId: dto.requestId,
      messageType: pdf ? 'document' : 'image',
      body: caption ?? null,
      send: async (replyId) => {
        const upload = await api.uploadMedia(file.buffer, mimeType, fileName);
        // Kept even when the upload fails, so the thread shows what was tried.
        await this.media.storeUploaded(
          { accountId: account.id, replyId },
          { data: file.buffer, mimeType, fileName },
          upload.ok ? upload.mediaId : null,
        );
        if (!upload.ok) return { outcome: 'FAILED', code: upload.code };
        return pdf
          ? api.sendDocument(phone, upload.mediaId, fileName, caption)
          : api.sendImage(phone, upload.mediaId, caption ?? '');
      },
    });
  }

  /**
   * An approved template, window open or not, also to a number that never
   * wrote. Re-read from Meta so a paused or rejected one is never sent.
   */
  async sendTemplate(
    scope: WaCampaignScope,
    actorUserId: string,
    id: string,
    dto: SendTemplateDto,
  ): Promise<InboxMessageView> {
    const account = await this.accounts.getReady(scope);
    const phone = toPhone(id);
    const earlier = await this.earlier(account, phone, dto.requestId);
    if (earlier) return earlier;
    const template = (await this.templatesService.fetch(account))
      .filter(inboxSendable)
      .find((t) => t.name === dto.name && t.language === dto.language);
    if (!template) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_not_found',
      );
    }
    if (
      dto.parameters.length !== variableCount(template.body) ||
      !dto.parameters.every(parameterValid)
    ) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_parameters',
      );
    }
    const parameters = dto.parameters.map((p) => p.trim());
    const api = this.accounts.apiFor(account);
    return this.deliver(account, actorUserId, phone, {
      requestId: dto.requestId,
      messageType: 'template',
      body: renderTemplate(
        template.headerText,
        template.body ?? '',
        template.footer,
        parameters,
      ),
      template: {
        name: template.name,
        language: template.language,
        category: template.category,
      },
      send: () =>
        api.sendTemplate(phone, {
          name: template.name,
          language: template.language,
          bodyParameters: parameters,
        }),
    });
  }

  /**
   * A campaign's message to a test number, with the variables of its first
   * recipient (or the column names when the list is empty). Recorded like an
   * inbox template send, so its delivery shows in the inbox.
   */
  async sendCampaignTest(
    account: WaCampaignAccount,
    actorUserId: string,
    rawPhone: string,
    message: {
      requestId: string;
      template: { name: string; language: string; category: string };
      header: string | null;
      body: string;
      footer: string | null;
      parameters: string[];
      headerImageMediaId?: string;
    },
  ): Promise<{ phone: string; sent: boolean; errorCode: string | null }> {
    const phone = normalizeWaCampaignPhone(rawPhone);
    if (!phone)
      return { phone: rawPhone, sent: false, errorCode: 'invalid_phone' };
    const api = this.accounts.apiFor(account);
    try {
      const view = await this.deliver(account, actorUserId, phone, {
        requestId: message.requestId,
        messageType: 'template',
        body: renderTemplate(
          message.header,
          message.body,
          message.footer,
          message.parameters,
        ),
        template: message.template,
        send: () =>
          api.sendTemplate(phone, {
            name: message.template.name,
            language: message.template.language,
            bodyParameters: message.parameters,
            headerImageMediaId: message.headerImageMediaId,
          }),
      });
      return {
        phone,
        sent: view.state !== 'failed',
        errorCode: view.errorCode,
      };
    } catch (error) {
      const reason = (error as I18nBadRequestException).details?.[0];
      const errorCode =
        typeof reason === 'string' && reason ? reason : 'failed';
      return { phone, sent: false, errorCode };
    }
  }

  /** Normalises a number typed by a person into a conversation id. */
  conversationIdOf(raw: string): string {
    const phone = normalizeWaCampaignPhone(raw);
    if (!phone) {
      throw new I18nBadRequestException('whatsapp.campaigns.phone_invalid');
    }
    return phone.slice(1);
  }

  /**
   * Records the attempt, sends it once and records the outcome. A concurrent
   * submit with the same request id returns the first attempt. Throws on a
   * definite failure; `unknown` is returned.
   */
  private async deliver(
    account: WaCampaignAccount,
    actorUserId: string,
    phone: string,
    attempt: {
      requestId: string;
      messageType: ReplyMessageType;
      body: string | null;
      template?: { name: string; language: string; category: string };
      send: (replyId: string) => Promise<SendOutcome>;
    },
  ): Promise<InboxMessageView> {
    const repo = this.dataSource.getRepository(WaCampaignReply);
    const inserted = await repo
      .createQueryBuilder()
      .insert()
      .values({
        accountId: account.id,
        sentByUserId: actorUserId,
        requestId: attempt.requestId,
        toPhone: phone,
        messageType: attempt.messageType,
        body: attempt.body,
        templateName: attempt.template?.name ?? null,
        templateLanguage: attempt.template?.language ?? null,
        templateCategory: attempt.template?.category.slice(0, 20) ?? null,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    const replyId = (inserted.raw as Array<{ id: string }>)[0]?.id;
    if (!replyId) {
      const first = await repo.findOneByOrFail({
        requestId: attempt.requestId,
      });
      return this.repeat(account, phone, first);
    }

    let result: SendOutcome;
    try {
      result = await attempt.send(replyId);
    } catch (error) {
      // Only our own code can throw here, before Meta was called.
      this.logger.warn(`Reply ${replyId} not sent: ${(error as Error).name}`);
      result = { outcome: 'FAILED', code: 'internal' };
    }
    const state =
      result.outcome === 'SENT'
        ? WaCampaignReplyState.SENT
        : result.outcome === 'UNKNOWN'
          ? WaCampaignReplyState.UNKNOWN
          : WaCampaignReplyState.FAILED; // RETRY too: the person decides to write again
    await repo.update(replyId, {
      state,
      ...(result.outcome === 'SENT'
        ? { providerMessageId: result.messageId, sentAt: new Date() }
        : { errorCode: result.code.slice(0, 60) }),
      ...(state === WaCampaignReplyState.FAILED && { failedAt: new Date() }),
    });
    // Answering a conversation reads it.
    await this.dataSource.query(
      `UPDATE wa_inbound SET "seen_at" = now()
        WHERE "account_id" = $1 AND "from_phone" = $2 AND ${UNREAD}`,
      [account.id, phone],
    );
    if (state === WaCampaignReplyState.FAILED) {
      const code = result.outcome === 'SENT' ? null : result.code;
      this.logger.warn(`Reply ${replyId} failed: ${code}`);
      throw failure(code);
    }
    return this.message(account, replyId);
  }

  private async earlier(
    account: WaCampaignAccount,
    phone: string,
    requestId: string,
  ): Promise<InboxMessageView | null> {
    const reply = await this.dataSource
      .getRepository(WaCampaignReply)
      .findOneBy({ requestId });
    return reply ? this.repeat(account, phone, reply) : null;
  }

  /** The same submit again: the first outcome, a failure included. */
  private async repeat(
    account: WaCampaignAccount,
    phone: string,
    reply: WaCampaignReply,
  ): Promise<InboxMessageView> {
    if (reply.toPhone !== phone || reply.accountId !== account.id) {
      throw new I18nNotFoundException(
        'whatsapp.campaigns.conversation_not_found',
      );
    }
    if (reply.state === WaCampaignReplyState.FAILED)
      throw failure(reply.errorCode);
    return this.message(account, reply.id);
  }

  private async message(
    account: WaCampaignAccount,
    replyId: string,
  ): Promise<InboxMessageView> {
    const reply = await this.dataSource
      .getRepository(WaCampaignReply)
      .findOneByOrFail({ id: replyId });
    const [row] = await this.dataSource.query<MessageRow[]>(
      `${this.messageRowsSql()} WHERE m.kind = 'reply' AND m.id = $4`,
      [account.id, account.workspaceId, reply.toPhone, replyId],
    );
    return toMessageView(row);
  }

  /** The window must be open for free-form messages. */
  private async openWindow(account: WaCampaignAccount, phone: string) {
    const header = await this.header(account, phone);
    if (!header.replyWindowClosesAt) {
      throw new I18nBadRequestException('whatsapp.campaigns.window_closed');
    }
    return header;
  }

  private messageRowsSql(): string {
    return `
      SELECT * FROM (
        SELECT m.id, m.direction, m.kind, m.meta_type, m.body, m.button_payload, m.state,
               m.delivery_status, m.error_code, u.name AS sent_by_name, m.at, m.details,
               m.template_name, m.template_category, m.campaign_id,
               c.name AS campaign_name, c."template_header_text" AS campaign_header,
               c."template_body" AS campaign_body, c."template_footer" AS campaign_footer,
               c."body_parameters" AS campaign_parameters, m.variables, m.recipient_name,
               md.id AS media_id, md.state::text AS media_state, md."mime_type" AS media_mime,
               md."file_name" AS media_file_name, md."size_bytes" AS media_size
          FROM (${THREAD_SQL}) m
          LEFT JOIN users u ON u.id = m.sent_by_user_id
          LEFT JOIN wa_campaigns c ON c.id = m.campaign_id
          LEFT JOIN wa_media md
            ON (m.kind = 'inbound' AND md."inbound_id" = m.id)
            OR (m.kind = 'reply' AND md."reply_id" = m.id)
      ) m`;
  }

  private async header(
    account: WaCampaignAccount,
    phone: string,
  ): Promise<ConversationView> {
    const [row] = await this.dataSource.query<LastRow[]>(
      `SELECT m.phone, m.direction, m.meta_type, m.body, m.at,
              (SELECT count(*) FROM wa_inbound u
                WHERE u."account_id" = $1 AND u."from_phone" = $2 AND u.${UNREAD}) AS unread,
              (SELECT max(i."received_at") FROM wa_inbound i
                WHERE i."account_id" = $1 AND i."from_phone" = $2) AS last_in
         FROM (${LIST_SQL}) m
        WHERE m.phone = $2
        ORDER BY m.at DESC, m.id DESC
        LIMIT 1`,
      [account.id, phone],
    );
    const contacts = await this.contacts(account, [phone]);
    if (!row) {
      // A number that only got campaign messages: a new conversation.
      return this.toConversation(
        {
          phone,
          direction: 'out',
          meta_type: null,
          body: null,
          at: new Date(),
          unread: '0',
          last_in: null,
        },
        contacts.get(phone),
      );
    }
    return this.toConversation(row, contacts.get(phone));
  }

  /** Number → display name and opt-out state. */
  private async contacts(
    account: WaCampaignAccount,
    phones: string[],
  ): Promise<Map<string, { name: string | null; optedOut: boolean }>> {
    if (!phones.length) return new Map();
    const rows = await this.dataSource.query<
      { phone: string; name: string | null; opted_out: boolean }[]
    >(
      `SELECT p.phone,
              COALESCE(
                (SELECT i."profile_name" FROM wa_inbound i
                  WHERE i."account_id" = $1 AND i."from_phone" = p.phone AND i."profile_name" IS NOT NULL
                  ORDER BY i."received_at" DESC LIMIT 1),
                (SELECT r.name FROM wa_campaign_recipients r
                   JOIN wa_campaigns c ON c.id = r."campaign_id"
                  WHERE c."workspace_id" IS NOT DISTINCT FROM $2 AND r.phone = p.phone
                    AND r.name IS NOT NULL
                  ORDER BY r."created_at" DESC LIMIT 1)
              ) AS name,
              EXISTS (SELECT 1 FROM wa_opt_outs o
                       WHERE o.phone = p.phone AND o."workspace_id" IS NOT DISTINCT FROM $2) AS opted_out
         FROM unnest($3::varchar[]) AS p(phone)`,
      [account.id, account.workspaceId, [...new Set(phones)]],
    );
    return new Map(
      rows.map((r) => [r.phone, { name: r.name, optedOut: r.opted_out }]),
    );
  }

  private toConversation(
    row: LastRow,
    contact: { name: string | null; optedOut: boolean } | undefined,
  ): ConversationView {
    const closes = row.last_in
      ? new Date(new Date(row.last_in).getTime() + REPLY_WINDOW_MS)
      : null;
    return {
      id: row.phone.replace(/^\+/, ''),
      phone: row.phone,
      name: contact?.name ?? null,
      lastAt: new Date(row.at).toISOString(),
      lastDirection: row.direction,
      lastMetaType: row.meta_type,
      lastBody: row.body,
      unread: Number(row.unread),
      replyWindowClosesAt:
        closes && closes.getTime() > Date.now() ? closes.toISOString() : null,
      optedOut: contact?.optedOut ?? false,
    };
  }
}

/** The text a template send shows in the thread. */
export function renderTemplate(
  header: string | null | undefined,
  body: string,
  footer: string | null | undefined,
  parameters: string[],
): string {
  return [header, fillVariables(body, parameters), footer]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4096);
}

function toMessageView(r: MessageRow): InboxMessageView {
  const campaignBody =
    r.kind === 'campaign' && r.campaign_body
      ? renderTemplate(
          r.campaign_header,
          r.campaign_body,
          r.campaign_footer,
          resolveParameters(r.campaign_parameters ?? [], {
            name: r.recipient_name,
            variables: r.variables ?? {},
          }),
        )
      : null;
  return {
    id: r.id,
    direction: r.direction,
    kind: r.kind,
    metaType: r.meta_type,
    body: campaignBody ?? r.body,
    buttonPayload: r.button_payload,
    state: r.state,
    deliveryStatus: r.delivery_status,
    errorCode: r.error_code,
    sentByName: r.sent_by_name,
    at: new Date(r.at).toISOString(),
    details: r.details,
    media: r.media_id
      ? {
          id: r.media_id,
          state: r.media_state!,
          mimeType: r.media_mime ?? 'application/octet-stream',
          fileName: r.media_file_name,
          sizeBytes: r.media_size === null ? null : Number(r.media_size),
        }
      : null,
    templateName: r.template_name,
    templateCategory: r.template_category,
    campaignId: r.campaign_id,
    campaignName: r.campaign_name,
  };
}

function meta(total: number, page: number, limit: number) {
  const totalPages = Math.ceil(total / limit);
  return {
    total,
    page,
    limit,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

/** A name WhatsApp shows the customer: no paths or odd characters. */
function safeFileName(name: string | undefined, pdf: boolean): string {
  const base = (name ?? '')
    .split(/[\\/]/)
    .pop()!
    .replace(/["<>|:*?]/g, '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 120);
  if (!base) return pdf ? 'file.pdf' : 'image';
  return pdf && !base.toLowerCase().endsWith('.pdf') ? `${base}.pdf` : base;
}

/** URL id `9665…` → stored `+9665…`. */
function toPhone(id: string): string {
  if (!CONVERSATION_ID.test(id)) {
    throw new I18nNotFoundException(
      'whatsapp.campaigns.conversation_not_found',
    );
  }
  return `+${id}`;
}
