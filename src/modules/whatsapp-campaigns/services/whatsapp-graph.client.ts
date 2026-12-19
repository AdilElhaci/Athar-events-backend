import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../../config/env.validation';

/**
 * The outcome of one send, classified so nothing is ever sent twice:
 * - `SENT`: Meta accepted it and returned a `wamid`.
 * - `FAILED`: a definite rejection; never retried.
 * - `RETRY`: definitely not sent (rate limit, connection refused); safe to try again.
 * - `UNKNOWN`: may have been sent (timeout after the request left, 5xx); never resent.
 * `code` is a short provider code (`meta_131026`), never a payload.
 */
export type SendOutcome =
  | { outcome: 'SENT'; messageId: string }
  | { outcome: 'FAILED' | 'RETRY' | 'UNKNOWN'; code: string };

export interface TemplateMessage {
  name: string;
  language: string;
  /** Body variables {{1}}…{{n}}, in order. */
  bodyParameters: string[];
  /** Uploaded media id for a template with an IMAGE header. */
  headerImageMediaId?: string;
}

export type UploadOutcome =
  { ok: true; mediaId: string } | { ok: false; retry: boolean; code: string };

/** A template sample image uploaded through the app's resumable upload. */
export type SampleUploadOutcome =
  | { ok: true; handle: string }
  | {
      ok: false;
      reason: 'not_configured' | 'network' | 'rejected';
      code: string;
    };

/**
 * `tooLarge`: Meta reports (or sends) more than the cap, nothing is kept.
 * `retry`: worth another attempt later (network, 5xx, rate limit).
 */
export type DownloadOutcome =
  | { ok: true; data: Buffer; mimeType: string }
  | { ok: false; tooLarge: true; size: number | null; mimeType: string | null }
  | { ok: false; tooLarge: false; retry: boolean; code: string };

/** One message template as Meta reports it. */
export interface MessageTemplate {
  id: string;
  name: string;
  language: string;
  /** `MARKETING`, `UTILITY` or `AUTHENTICATION`. */
  category: string;
  /** `APPROVED`, `PENDING`, `REJECTED`, `PAUSED`, `DISABLED`, … */
  status: string;
  rejectedReason: string | null;
  /** The BODY text with its {{n}} placeholders. */
  body: string | null;
  /** Button labels in order. */
  buttons: string[];
  /** `TEXT`, `IMAGE`, `VIDEO`, `DOCUMENT`, `LOCATION`, or null without a header. */
  headerFormat: string | null;
  headerText: string | null;
  footer: string | null;
  /** Button types in order (`QUICK_REPLY`, `URL`, `PHONE_NUMBER`, …). */
  buttonTypes: string[];
  /** True when a URL button has a {{n}} suffix that must be filled at send time. */
  dynamicUrlButton: boolean;
}

export type TemplatesOutcome =
  { ok: true; templates: MessageTemplate[] } | { ok: false; code: string };

/** A template to submit to Meta for review; the service validates it first. */
export interface NewTemplate {
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY';
  headerText?: string;
  /** An IMAGE header: the handle of the sample image from `uploadTemplateSample`. */
  headerImageHandle?: string;
  body: string;
  /** One sample value per body variable, in order (Meta requires them). */
  bodyExamples: string[];
  footerText?: string;
  quickReplies: string[];
}

/**
 * `exists`: Meta already has this name in this language. `network`: Meta was
 * not reached. `userMessage` is Meta's explanation, shown, never logged.
 */
export type TemplateWriteOutcome =
  | { ok: true; id: string; status: string }
  | {
      ok: false;
      reason: 'exists' | 'rejected' | 'network' | 'not_configured';
      code: string;
      userMessage?: string;
    };

/** What Meta says about the phone number; proves the token and id are right. */
export type PhoneNumberOutcome =
  | {
      ok: true;
      displayPhoneNumber: string | null;
      verifiedName: string | null;
      qualityRating: string | null;
    }
  | { ok: false; network: boolean; code: string; userMessage?: string };

export interface WaCampaignCredentials {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  appId: string | null;
}

/** Everything Athar asks Meta for one connected number. */
export interface WaCampaignApi {
  getPhoneNumber(): Promise<PhoneNumberOutcome>;
  /** Subscribes the app to the WABA so its webhooks arrive. */
  subscribeApp(): Promise<{ ok: boolean; code?: string }>;
  listTemplates(): Promise<TemplatesOutcome>;
  createTemplate(template: NewTemplate): Promise<TemplateWriteOutcome>;
  deleteTemplate(id: string, name: string): Promise<TemplateWriteOutcome>;
  /** `to` is `+<digits>`; the plus is dropped for Meta. */
  sendTemplate(to: string, template: TemplateMessage): Promise<SendOutcome>;
  /** Accepted only inside the 24 h customer-service window. */
  sendText(to: string, body: string): Promise<SendOutcome>;
  sendImage(to: string, mediaId: string, caption: string): Promise<SendOutcome>;
  sendDocument(
    to: string,
    mediaId: string,
    fileName: string,
    caption?: string,
  ): Promise<SendOutcome>;
  uploadMedia(
    data: Buffer,
    mimeType: string,
    fileName: string,
  ): Promise<UploadOutcome>;
  uploadTemplateSample(
    data: Buffer,
    mimeType: string,
  ): Promise<SampleUploadOutcome>;
  downloadMedia(mediaId: string, maxBytes: number): Promise<DownloadOutcome>;
}

/** The DI token; tests swap in a fake that returns a scripted `WaCampaignApi`. */
export abstract class WaCampaignClient {
  abstract forAccount(credentials: WaCampaignCredentials): WaCampaignApi;
}

const TIMEOUT_MS = 15_000;
/** Downloads can be up to 16 MB. */
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** Meta serves media from `lookaside.fbsbx.com` (and other Meta hosts). */
const META_MEDIA_HOST = /(^|\.)(fbsbx\.com|whatsapp\.net|fbcdn\.net)$/i;
/** Throughput and spam limits: not accepted, try later. */
const RATE_LIMIT_CODES = new Set([4, 80007, 130429, 131048, 131056]);
/** Connection never established: nothing reached Meta. */
const NOT_SENT_NETWORK = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);
/** Meta pages templates; stop after this many pages so a bad `next` cannot loop. */
const MAX_TEMPLATE_PAGES = 10;
const TEMPLATE_FIELDS =
  'id,name,language,status,category,rejected_reason,components';
/** Meta's subcode for "a template with this name and language already exists". */
const TEMPLATE_EXISTS_SUBCODE = 2388024;

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const errorCode = (body: unknown): number | undefined => {
  const error = (body as { error?: { code?: unknown } } | null)?.error;
  return typeof error?.code === 'number' ? error.code : undefined;
};

const metaSubcode = (body: unknown): number | undefined => {
  const sub = (body as { error?: { error_subcode?: unknown } } | null)?.error
    ?.error_subcode;
  return typeof sub === 'number' ? sub : undefined;
};

const metaUserMessage = (body: unknown): string | undefined => {
  const error = (
    body as {
      error?: {
        error_user_msg?: unknown;
        error_user_title?: unknown;
        message?: unknown;
      };
    } | null
  )?.error;
  const text =
    str(error?.error_user_msg) ||
    str(error?.error_user_title) ||
    str(error?.message);
  return text ? text.slice(0, 500) : undefined;
};

const networkCode = (error: unknown): string | undefined => {
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === 'string' ? cause.code : undefined;
};

interface RawTemplate {
  id?: unknown;
  name?: unknown;
  language?: unknown;
  status?: unknown;
  category?: unknown;
  rejected_reason?: unknown;
  components?: Array<{
    type?: unknown;
    format?: unknown;
    text?: unknown;
    buttons?: Array<{ type?: unknown; text?: unknown; url?: unknown }>;
  }>;
}

/** The Graph API `components` array for a new template. */
export const toTemplateComponents = (t: NewTemplate): unknown[] => [
  ...(t.headerImageHandle
    ? [
        {
          type: 'HEADER',
          format: 'IMAGE',
          example: { header_handle: [t.headerImageHandle] },
        },
      ]
    : t.headerText
      ? [{ type: 'HEADER', format: 'TEXT', text: t.headerText }]
      : []),
  {
    type: 'BODY',
    text: t.body,
    ...(t.bodyExamples.length > 0
      ? { example: { body_text: [t.bodyExamples] } }
      : {}),
  },
  ...(t.footerText ? [{ type: 'FOOTER', text: t.footerText }] : []),
  ...(t.quickReplies.length > 0
    ? [
        {
          type: 'BUTTONS',
          buttons: t.quickReplies.map((text) => ({
            type: 'QUICK_REPLY',
            text,
          })),
        },
      ]
    : []),
];

export const toMessageTemplate = (raw: RawTemplate): MessageTemplate => {
  const components = Array.isArray(raw.components) ? raw.components : [];
  const body = components.find((c) => c.type === 'BODY');
  const header = components.find((c) => c.type === 'HEADER');
  const footer = components.find((c) => c.type === 'FOOTER');
  const buttons = components.find((c) => c.type === 'BUTTONS');
  const buttonList = Array.isArray(buttons?.buttons) ? buttons.buttons : [];
  const reason = str(raw.rejected_reason);
  return {
    id: str(raw.id),
    name: str(raw.name),
    language: str(raw.language),
    category: str(raw.category),
    status: str(raw.status),
    // Meta sends "NONE" when there is no rejection.
    rejectedReason: reason && reason !== 'NONE' ? reason : null,
    body: typeof body?.text === 'string' ? body.text : null,
    buttons: buttonList.map((b) => str(b.text)).filter(Boolean),
    headerFormat: header ? str(header.format) || 'TEXT' : null,
    headerText: typeof header?.text === 'string' ? header.text : null,
    footer: typeof footer?.text === 'string' ? footer.text : null,
    buttonTypes: buttonList.map((b) => str(b.type)),
    dynamicUrlButton: buttonList.some(
      (b) => b.type === 'URL' && /\{\{\s*\d+\s*\}\}/.test(str(b.url)),
    ),
  };
};

/** Graph API calls for one number. Never throws: every failure is an outcome. */
export class HttpWaCampaignApi implements WaCampaignApi {
  constructor(
    private readonly baseUrl: string,
    private readonly credentials: WaCampaignCredentials,
  ) {}

  private get token(): string {
    return this.credentials.accessToken;
  }

  private get auth() {
    return { Authorization: `Bearer ${this.token}` };
  }

  async getPhoneNumber(): Promise<PhoneNumberOutcome> {
    const url = new URL(`${this.baseUrl}/${this.credentials.phoneNumberId}`);
    url.searchParams.set(
      'fields',
      'display_phone_number,verified_name,quality_rating',
    );
    let response: Response;
    try {
      response = await fetch(url, {
        headers: this.auth,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return {
        ok: false,
        network: true,
        code: networkCode(error) ?? 'network',
      };
    }
    const body = (await response.json().catch(() => null)) as {
      display_phone_number?: unknown;
      verified_name?: unknown;
      quality_rating?: unknown;
    } | null;
    if (!response.ok)
      return {
        ok: false,
        network: response.status >= 500 || response.status === 429,
        code: `meta_${errorCode(body) ?? response.status}`,
        userMessage: metaUserMessage(body),
      };
    return {
      ok: true,
      displayPhoneNumber: str(body?.display_phone_number) || null,
      verifiedName: str(body?.verified_name) || null,
      qualityRating: str(body?.quality_rating) || null,
    };
  }

  async subscribeApp(): Promise<{ ok: boolean; code?: string }> {
    try {
      const response = await fetch(
        `${this.baseUrl}/${this.credentials.wabaId}/subscribed_apps`,
        {
          method: 'POST',
          headers: this.auth,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      const body = (await response.json().catch(() => null)) as {
        success?: unknown;
      } | null;
      if (response.ok && body?.success === true) return { ok: true };
      return { ok: false, code: `meta_${errorCode(body) ?? response.status}` };
    } catch (error) {
      return { ok: false, code: networkCode(error) ?? 'network' };
    }
  }

  async listTemplates(): Promise<TemplatesOutcome> {
    const templates: MessageTemplate[] = [];
    const first = new URL(
      `${this.baseUrl}/${this.credentials.wabaId}/message_templates`,
    );
    first.searchParams.set('fields', TEMPLATE_FIELDS);
    first.searchParams.set('limit', '100');
    let next: string | undefined = first.toString();
    for (let page = 0; next && page < MAX_TEMPLATE_PAGES; page++) {
      let response: Response;
      try {
        response = await fetch(next, {
          headers: this.auth,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        return { ok: false, code: networkCode(error) ?? 'network' };
      }
      const body = (await response.json().catch(() => null)) as {
        data?: RawTemplate[];
        paging?: { next?: unknown };
      } | null;
      if (!response.ok || !Array.isArray(body?.data))
        return {
          ok: false,
          code: `meta_${errorCode(body) ?? response.status}`,
        };
      templates.push(...body.data.map(toMessageTemplate));
      next =
        typeof body.paging?.next === 'string' ? body.paging.next : undefined;
    }
    return { ok: true, templates };
  }

  /**
   * Graph API resumable upload: open a session on the app, then send the
   * bytes with `Authorization: OAuth <token>`. Meta answers `{ h: <handle> }`.
   */
  async uploadTemplateSample(
    data: Buffer,
    mimeType: string,
  ): Promise<SampleUploadOutcome> {
    const appId = this.credentials.appId;
    if (!appId)
      return { ok: false, reason: 'not_configured', code: 'app_id_missing' };
    const session = new URL(`${this.baseUrl}/${appId}/uploads`);
    session.searchParams.set(
      'file_name',
      mimeType === 'image/png' ? 'sample.png' : 'sample.jpg',
    );
    session.searchParams.set('file_length', String(data.length));
    session.searchParams.set('file_type', mimeType);
    let uploadId: string;
    try {
      const response = await fetch(session, {
        method: 'POST',
        headers: this.auth,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => null)) as {
        id?: unknown;
      } | null;
      if (!response.ok || typeof body?.id !== 'string')
        return {
          ok: false,
          reason: 'rejected',
          code: `meta_${errorCode(body) ?? response.status}`,
        };
      uploadId = body.id;
    } catch (error) {
      return {
        ok: false,
        reason: 'network',
        code: networkCode(error) ?? 'network',
      };
    }
    try {
      const response = await fetch(`${this.baseUrl}/${uploadId}`, {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${this.token}`,
          file_offset: '0',
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(data),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json().catch(() => null)) as {
        h?: unknown;
      } | null;
      if (!response.ok || typeof body?.h !== 'string')
        return {
          ok: false,
          reason: 'rejected',
          code: `meta_${errorCode(body) ?? response.status}`,
        };
      return { ok: true, handle: body.h };
    } catch (error) {
      return {
        ok: false,
        reason: 'network',
        code: networkCode(error) ?? 'network',
      };
    }
  }

  createTemplate(template: NewTemplate): Promise<TemplateWriteOutcome> {
    return this.writeTemplate(
      `${this.baseUrl}/${this.credentials.wabaId}/message_templates`,
      {
        method: 'POST',
        headers: { ...this.auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: template.name,
          language: template.language,
          category: template.category,
          components: toTemplateComponents(template),
        }),
      },
    );
  }

  deleteTemplate(id: string, name: string): Promise<TemplateWriteOutcome> {
    const url = new URL(
      `${this.baseUrl}/${this.credentials.wabaId}/message_templates`,
    );
    url.searchParams.set('hsm_id', id);
    url.searchParams.set('name', name);
    return this.writeTemplate(url.toString(), {
      method: 'DELETE',
      headers: this.auth,
    });
  }

  private async writeTemplate(
    url: string,
    init: RequestInit,
  ): Promise<TemplateWriteOutcome> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return {
        ok: false,
        reason: 'network',
        code: networkCode(error) ?? (error as Error).name,
      };
    }
    const body = (await response.json().catch(() => null)) as {
      id?: unknown;
      status?: unknown;
      success?: unknown;
    } | null;
    if (response.ok && (typeof body?.id === 'string' || body?.success === true))
      return { ok: true, id: str(body?.id), status: str(body?.status) };
    const code = `meta_${errorCode(body) ?? response.status}`;
    if (response.status >= 500 || response.status === 429)
      return { ok: false, reason: 'network', code };
    return {
      ok: false,
      reason:
        metaSubcode(body) === TEMPLATE_EXISTS_SUBCODE ? 'exists' : 'rejected',
      code,
      userMessage: metaUserMessage(body),
    };
  }

  sendTemplate(to: string, template: TemplateMessage): Promise<SendOutcome> {
    return this.sendMessage({
      to: to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        components: [
          ...(template.headerImageMediaId
            ? [
                {
                  type: 'header',
                  parameters: [
                    {
                      type: 'image',
                      image: { id: template.headerImageMediaId },
                    },
                  ],
                },
              ]
            : []),
          // Meta rejects an empty parameter list.
          ...(template.bodyParameters.length > 0
            ? [
                {
                  type: 'body',
                  parameters: template.bodyParameters.map((text) => ({
                    type: 'text',
                    text,
                  })),
                },
              ]
            : []),
        ],
      },
    });
  }

  sendText(to: string, body: string): Promise<SendOutcome> {
    return this.sendMessage({
      to: to.replace(/^\+/, ''),
      type: 'text',
      text: { body, preview_url: false },
    });
  }

  sendImage(
    to: string,
    mediaId: string,
    caption: string,
  ): Promise<SendOutcome> {
    return this.sendMessage({
      to: to.replace(/^\+/, ''),
      type: 'image',
      image: { id: mediaId, ...(caption ? { caption } : {}) },
    });
  }

  sendDocument(
    to: string,
    mediaId: string,
    fileName: string,
    caption?: string,
  ): Promise<SendOutcome> {
    return this.sendMessage({
      to: to.replace(/^\+/, ''),
      type: 'document',
      document: {
        id: mediaId,
        filename: fileName,
        ...(caption ? { caption } : {}),
      },
    });
  }

  async downloadMedia(
    mediaId: string,
    maxBytes: number,
  ): Promise<DownloadOutcome> {
    const fail = (retry: boolean, code: string): DownloadOutcome => ({
      ok: false,
      tooLarge: false,
      retry,
      code,
    });

    // 1. Media id → a short-lived download URL (about five minutes).
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/${encodeURIComponent(mediaId)}`, {
        headers: this.auth,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return fail(true, networkCode(error) ?? 'network');
    }
    const info = (await response.json().catch(() => null)) as {
      url?: unknown;
      mime_type?: unknown;
      file_size?: unknown;
    } | null;
    if (!response.ok || typeof info?.url !== 'string')
      return fail(
        response.status >= 500 || response.status === 429,
        `meta_${errorCode(info) ?? response.status}`,
      );
    const mimeType = str(info.mime_type) || 'application/octet-stream';
    const size = typeof info.file_size === 'number' ? info.file_size : null;
    if (size !== null && size > maxBytes)
      return { ok: false, tooLarge: true, size, mimeType };
    // The token goes only to Meta's own media host, never to a URL from elsewhere.
    let url: URL;
    try {
      url = new URL(info.url);
    } catch {
      return fail(false, 'media_url_invalid');
    }
    if (url.protocol !== 'https:' || !META_MEDIA_HOST.test(url.hostname))
      return fail(false, 'media_url_host');

    // 2. The bytes, with the same token, stopping at the cap.
    let file: Response;
    try {
      file = await fetch(url, {
        headers: this.auth,
        redirect: 'error',
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
    } catch (error) {
      return fail(true, networkCode(error) ?? 'network');
    }
    if (!file.ok || !file.body)
      return fail(
        file.status >= 500 || file.status === 429 || file.status === 404,
        `media_http_${file.status}`,
      );
    const declared = Number(file.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await file.body.cancel().catch(() => undefined);
      return { ok: false, tooLarge: true, size: declared, mimeType };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for await (const chunk of file.body as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength;
        if (total > maxBytes)
          return { ok: false, tooLarge: true, size: size ?? total, mimeType };
        chunks.push(chunk);
      }
    } catch (error) {
      return fail(true, networkCode(error) ?? 'network');
    }
    return { ok: true, data: Buffer.concat(chunks), mimeType };
  }

  async uploadMedia(
    data: Buffer,
    mimeType: string,
    fileName: string,
  ): Promise<UploadOutcome> {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append(
      'file',
      new Blob([new Uint8Array(data)], { type: mimeType }),
      fileName,
    );
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/${this.credentials.phoneNumberId}/media`,
        {
          method: 'POST',
          headers: this.auth,
          body: form,
          signal: AbortSignal.timeout(
            data.length > 1_000_000 ? DOWNLOAD_TIMEOUT_MS : TIMEOUT_MS,
          ),
        },
      );
    } catch (error) {
      // An upload creates nothing the customer sees, so it is safe to retry.
      return { ok: false, retry: true, code: networkCode(error) ?? 'network' };
    }
    const body = (await response.json().catch(() => null)) as {
      id?: unknown;
    } | null;
    if (response.ok && typeof body?.id === 'string')
      return { ok: true, mediaId: body.id };
    return {
      ok: false,
      retry: response.status >= 500 || response.status === 429,
      code: `meta_${errorCode(body) ?? response.status}`,
    };
  }

  private async sendMessage(
    payload: Record<string, unknown>,
  ): Promise<SendOutcome> {
    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/${this.credentials.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: { ...this.auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch (error) {
      const code = networkCode(error);
      if (code && NOT_SENT_NETWORK.has(code)) return { outcome: 'RETRY', code };
      return { outcome: 'UNKNOWN', code: code ?? (error as Error).name };
    }
    const body = (await response.json().catch(() => null)) as {
      messages?: Array<{ id?: unknown }>;
    } | null;
    const messageId = body?.messages?.[0]?.id;
    if (response.ok && typeof messageId === 'string')
      return { outcome: 'SENT', messageId };
    if (response.ok) return { outcome: 'UNKNOWN', code: 'no_message_id' };
    const code = errorCode(body);
    if (response.status === 429 || (code && RATE_LIMIT_CODES.has(code)))
      return { outcome: 'RETRY', code: `meta_${code ?? 429}` };
    if (response.status >= 500)
      return { outcome: 'UNKNOWN', code: `meta_${code ?? response.status}` };
    return { outcome: 'FAILED', code: `meta_${code ?? response.status}` };
  }
}

@Injectable()
export class HttpWaCampaignClient extends WaCampaignClient {
  private readonly baseUrl: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    super();
    const base = config.get('WHATSAPP_GRAPH_BASE_URL', { infer: true });
    const version = config.get('WHATSAPP_GRAPH_VERSION', { infer: true });
    this.baseUrl = `${base}/${version}`;
  }

  forAccount(credentials: WaCampaignCredentials): WaCampaignApi {
    return new HttpWaCampaignApi(this.baseUrl, credentials);
  }
}
