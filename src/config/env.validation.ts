import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
  IsEmail,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true';

/** Every environment variable the API reads. Validated once at boot (W5: no silent defaults for secrets). */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  PORT = 4000;

  @IsUrl({ require_tld: false })
  APP_ORIGIN!: string;

  @IsString()
  CORS_ORIGINS!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  TRUST_PROXY_HOPS = 0;

  @IsString()
  DB_HOST!: string;

  @Type(() => Number)
  @IsInt()
  DB_PORT = 5432;

  @IsString()
  DB_USER!: string;

  @IsString()
  DB_PASSWORD!: string;

  @IsString()
  DB_NAME!: string;

  @Transform(toBool)
  @IsBoolean()
  DB_SSL = false;

  @IsString()
  REDIS_URL!: string;

  @IsString()
  @MinLength(32)
  JWT_SECRET!: string;

  @IsString()
  @MinLength(32)
  TOKEN_PEPPER!: string;

  @IsString()
  @MinLength(32)
  OTP_SECRET!: string;

  /** D-55: derives the guests' QR tokens so reminders can carry the same QR. Losing it breaks them. */
  @IsString()
  @MinLength(32)
  QR_TOKEN_SECRET!: string;

  @IsString()
  JWT_ISSUER = 'athar-events';

  @IsString()
  JWT_AUDIENCE = 'athar-events-web';

  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS = 900;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TTL_DAYS = 30;

  @Transform(toBool)
  @IsBoolean()
  COOKIE_SECURE = true;

  @IsOptional()
  @IsString()
  SMTP_HOST?: string;

  @Type(() => Number)
  @IsInt()
  SMTP_PORT = 587;

  @Transform(toBool)
  @IsBoolean()
  SMTP_SECURE = false;

  @IsOptional()
  @IsString()
  SMTP_USER?: string;

  @IsOptional()
  @IsString()
  SMTP_PASSWORD?: string;

  @IsString()
  MAIL_FROM!: string;

  /** Team inbox for contact-form messages; defaults to MAIL_FROM. */
  @IsOptional()
  @IsString()
  CONTACT_INBOX?: string;

  @IsString()
  MAIL_FROM_NAME = 'أثر للمناسبات';

  /** Unset: checkout answers 503 and nothing calls Moyasar. `sk_live_` is refused outside production. */
  @IsOptional()
  @IsString()
  MOYASAR_SECRET_KEY?: string;

  /** Unused while checkout is the hosted invoice; kept so the server env mirrors the dashboard. */
  @IsOptional()
  @IsString()
  MOYASAR_PUBLISHABLE_KEY?: string;

  /** Shared with the webhook registered in the Moyasar dashboard. Unset: every webhook answers 401. */
  @IsOptional()
  @IsString()
  @MinLength(16)
  MOYASAR_WEBHOOK_SECRET?: string;

  @IsUrl({ require_tld: false })
  MOYASAR_API_BASE_URL = 'https://api.moyasar.com/v1';

  /** Graph API version used for every Meta call. */
  @Matches(/^v\d+\.\d+$/)
  WHATSAPP_GRAPH_VERSION = 'v23.0';

  @IsUrl({ require_tld: false })
  WHATSAPP_GRAPH_BASE_URL = 'https://graph.facebook.com';

  /** The sender's Phone Number ID (not the phone number). Unset: nothing is sent to Meta. */
  @IsOptional()
  @Matches(/^\d{5,30}$/)
  WHATSAPP_PHONE_NUMBER_ID?: string;

  /** WhatsApp Business Account ID (template management). */
  @IsOptional()
  @Matches(/^\d{5,30}$/)
  WHATSAPP_WABA_ID?: string;

  /** System-user token with whatsapp_business_messaging and whatsapp_business_management. */
  @IsOptional()
  @IsString()
  WHATSAPP_ACCESS_TOKEN?: string;

  /** Meta app secret; signs every webhook (X-Hub-Signature-256). Unset: every webhook answers 401. */
  @IsOptional()
  @IsString()
  @MinLength(16)
  WHATSAPP_APP_SECRET?: string;

  /** Our own random string, entered as "Verify token" in the app's webhook settings. */
  @IsOptional()
  @IsString()
  @MinLength(16)
  WHATSAPP_VERIFY_TOKEN?: string;

  /** Key for the WhatsApp campaign account secrets (token, app secret) stored in the database. Required before a campaign number is connected. */
  @IsOptional()
  @IsString()
  @MinLength(32)
  WHATSAPP_CAMPAIGN_ENCRYPTION_KEY?: string;

  /** Public HTTPS origin of this API, shown in the campaign webhook URL (e.g. https://api.example.sa). */
  @IsOptional()
  @IsUrl({ require_tld: false })
  API_PUBLIC_URL?: string;

  /** Name of the Arabic invitation template submitted to Meta (ADR-0003). */
  @IsString()
  WHATSAPP_INVITATION_TEMPLATE = 'athar_invitation';

  /**
   * The Meta app id (App settings > Basic). Needed only to create templates with an image header
   * from the dashboard: Meta takes the sample image through the app's resumable upload.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{5,20}$/)
  WHATSAPP_APP_ID?: string;

  /**
   * The template's state at Meta, set by hand until the template-status webhook exists (T-P1-10).
   * Scheduling is refused unless it is APPROVED (SP-04, integrations.md).
   */
  @IsIn(['PENDING', 'APPROVED', 'REJECTED'])
  WHATSAPP_INVITATION_TEMPLATE_STATUS: 'PENDING' | 'APPROVED' | 'REJECTED' =
    'PENDING';

  /**
   * Invitations (business-initiated templates) sent in any rolling 24 h, all events together. Keep
   * it at or below the number's Meta messaging limit (WhatsApp Manager > Insights); above it Meta
   * rejects sends. Invitations past the limit stay queued for the next window. 0 = no limit.
   * QR images answer a guest's reply (service window) and do not count (OQ-21).
   */
  @IsInt()
  @Min(0)
  WHATSAPP_DAILY_INVITATION_LIMIT = 1000;

  /** SP-07 journey templates (Arabic, UTILITY); a step is skipped while its template is not APPROVED. */
  @IsString()
  WHATSAPP_TEMPLATE_FOLLOWUP = 'athar_followup';

  @IsString()
  WHATSAPP_TEMPLATE_FOLLOWUP_FINAL = 'athar_followup_final';

  @IsString()
  WHATSAPP_TEMPLATE_REMINDER = 'athar_reminder';

  @IsString()
  WHATSAPP_TEMPLATE_REMINDER_FINAL = 'athar_reminder_final';

  @IsString()
  WHATSAPP_TEMPLATE_THANKS = 'athar_thanks';

  /** M02 with the QR after the 24 h window (an admin accepted a late reply). */
  @IsString()
  WHATSAPP_TEMPLATE_CONFIRMATION = 'athar_confirmation';

  /** SP-07 rule 1: a journey step found later than this after its due time is never sent. */
  @IsInt()
  @Min(1)
  JOURNEY_MISSED_GRACE_MINUTES = 120;

  /**
   * The WhatsApp number visitors write to for the public demo (/try-whatsapp), digits only
   * (e.g. 9665XXXXXXXX): the business number behind WHATSAPP_PHONE_NUMBER_ID. Empty turns the demo off.
   */
  @IsOptional()
  @Matches(/^\d{8,15}$/)
  WHATSAPP_DEMO_NUMBER?: string;

  /** Demos started (code received) in any rolling 24 h, all visitors together. 0 = no limit. */
  @IsInt()
  @Min(0)
  WHATSAPP_DEMO_DAILY_LIMIT = 200;

  /** D-49: the WhatsApp auto-reply menu answers inbound messages. Off unless set to true. */
  @Transform(toBool)
  @IsBoolean()
  WHATSAPP_BOT_ENABLED = false;

  /** D-49: hours the bot stays silent on a number after a handoff or an admin reply. */
  @IsInt()
  @Min(1)
  @Max(72)
  WHATSAPP_BOT_HANDOFF_HOURS = 12;

  /**
   * Comma-separated roles this process runs (D-09): `api` (HTTP), `worker` (BullMQ processors),
   * `scheduler` (sweepers, reconciliation, alerts). One container runs all three by default.
   */
  @Matches(/^(api|worker|scheduler)(,(api|worker|scheduler))*$/)
  PROCESS_ROLES = 'api,worker,scheduler';

  /**
   * Operations alerts (operations.md) are e-mailed here every 5 minutes while a condition holds,
   * at most once every 6 hours per alert. Unset: alerts are only logged.
   */
  @IsOptional()
  @IsEmail()
  OPS_ALERT_EMAIL?: string;

  /**
   * Web Push (VAPID) keys for admin notifications of new inbox messages. Generate once with
   * `pnpm exec web-push generate-vapid-keys`; changing them drops every device's subscription.
   * Unset: push is off and the dashboard hides the switch.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{80,100}$/)
  WEB_PUSH_PUBLIC_KEY?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{40,50}$/)
  WEB_PUSH_PRIVATE_KEY?: string;

  /** Contact the push services may use (`mailto:` or https). Default: `APP_ORIGIN`. */
  @IsOptional()
  @Matches(/^(mailto:\S+@\S+|https:\/\/\S+)$/)
  WEB_PUSH_SUBJECT?: string;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const names = errors.map((e) => e.property).join(', ');
    throw new Error(`Invalid environment configuration: ${names}`);
  }
  if (
    env.NODE_ENV !== NodeEnv.Production &&
    env.MOYASAR_SECRET_KEY?.startsWith('sk_live_')
  )
    throw new Error('MOYASAR_SECRET_KEY must be a test key outside production');
  if (!env.WEB_PUSH_PUBLIC_KEY !== !env.WEB_PUSH_PRIVATE_KEY)
    throw new Error(
      'WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY must be set together',
    );
  if (env.NODE_ENV === NodeEnv.Production) {
    if (!env.SMTP_HOST) throw new Error('SMTP_HOST is required in production');
    if (!env.COOKIE_SECURE)
      throw new Error('COOKIE_SECURE must be true in production');
    const secrets = [
      env.JWT_SECRET,
      env.TOKEN_PEPPER,
      env.OTP_SECRET,
      env.QR_TOKEN_SECRET,
    ];
    if (new Set(secrets).size !== secrets.length)
      throw new Error(
        'JWT_SECRET, TOKEN_PEPPER, OTP_SECRET and QR_TOKEN_SECRET must differ',
      );
  }
  return env;
}

export const corsOrigins = (value: string): string[] =>
  value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
