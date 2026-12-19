import { createHash, randomBytes } from 'node:crypto';
import {
  HttpStatus,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import type { EnvironmentVariables } from '../../../config/env.validation';
import {
  I18nBadRequestException,
  I18nConflictException,
  I18nException,
} from '../support/errors';
import { WaCampaignSecretService } from '../support/secret.service';
import {
  SaveWaCampaignAccountDto,
  WaCampaignAccountDto,
} from '../dto/whatsapp-account.dto';
import { WaCampaignAccount } from '../entities/whatsapp-account.entity';
import { WaCampaignApi, WaCampaignClient } from './whatsapp-graph.client';

/** A workspace id, or null for the platform's own number. */
export type WaCampaignScope = string | null;

export const hashVerifyToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** Connected WhatsApp numbers: storage, verification with Meta, API access. */
@Injectable()
export class WaCampaignAccountsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(WaCampaignAccountsService.name);

  /** Startup: the number of the invitation settings (WHATSAPP_*) is the campaign number too. */
  async onApplicationBootstrap(): Promise<void> {
    await this.syncFromEnv().catch((error: Error) =>
      this.logger.warn(`Campaign account sync failed: ${error.name}`),
    );
  }

  /** True when the invitation settings provide the number; then it is not edited here. */
  isManagedByEnv(): boolean {
    return this.envAccount() !== null;
  }

  private envAccount() {
    const phoneNumberId = this.config.get('WHATSAPP_PHONE_NUMBER_ID', {
      infer: true,
    });
    const wabaId = this.config.get('WHATSAPP_WABA_ID', { infer: true });
    const accessToken = this.config.get('WHATSAPP_ACCESS_TOKEN', {
      infer: true,
    });
    const appSecret = this.config.get('WHATSAPP_APP_SECRET', { infer: true });
    if (!phoneNumberId || !wabaId || !accessToken || !appSecret) return null;
    return {
      phoneNumberId,
      wabaId,
      accessToken,
      appSecret,
      appId: this.config.get('WHATSAPP_APP_ID', { infer: true }) ?? null,
      verifyToken:
        this.config.get('WHATSAPP_VERIFY_TOKEN', { infer: true }) ?? null,
    };
  }

  /** Copies the invitation settings into the platform row (no Meta call: invitations verified them). */
  async syncFromEnv(): Promise<void> {
    const env = this.envAccount();
    if (!env) return;
    const existing = await this.find(null);
    const verifyToken =
      env.verifyToken ??
      this.secrets.decryptSafe(existing?.verifyTokenEncrypted) ??
      randomBytes(24).toString('base64url');
    await this.repository.save(
      this.repository.create({
        ...existing,
        workspaceId: null,
        wabaId: env.wabaId,
        phoneNumberId: env.phoneNumberId,
        appId: env.appId,
        accessTokenEncrypted: this.secrets.encrypt(env.accessToken),
        appSecretEncrypted: this.secrets.encrypt(env.appSecret),
        verifyTokenEncrypted: this.secrets.encrypt(verifyToken),
        verifyTokenHash: hashVerifyToken(verifyToken),
        dailyLimit: existing?.dailyLimit ?? 250,
        verifiedAt: new Date(),
      }),
    );
  }

  constructor(
    @InjectRepository(WaCampaignAccount)
    private readonly repository: Repository<WaCampaignAccount>,
    private readonly dataSource: DataSource,
    private readonly secrets: WaCampaignSecretService,
    private readonly client: WaCampaignClient,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  find(scope: WaCampaignScope): Promise<WaCampaignAccount | null> {
    return this.repository.findOneBy({ workspaceId: scope ?? IsNull() });
  }

  findById(id: string): Promise<WaCampaignAccount | null> {
    return this.repository.findOneBy({ id });
  }

  findByPhoneNumberId(
    phoneNumberId: string,
  ): Promise<WaCampaignAccount | null> {
    return this.repository.findOneBy({ phoneNumberId });
  }

  findByVerifyToken(token: string): Promise<WaCampaignAccount | null> {
    return this.repository.findOneBy({
      verifyTokenHash: hashVerifyToken(token),
    });
  }

  /** The account that passed Meta's check; throws when sending is not set up. */
  async getReady(scope: WaCampaignScope): Promise<WaCampaignAccount> {
    const account = await this.find(scope);
    if (
      !account?.verifiedAt ||
      !this.secrets.decryptSafe(account.accessTokenEncrypted)
    ) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.account_not_configured',
      );
    }
    return account;
  }

  /** Graph API access for the account; throws when its token cannot be read. */
  apiFor(account: WaCampaignAccount): WaCampaignApi {
    const accessToken = this.secrets.decryptSafe(account.accessTokenEncrypted);
    if (!accessToken) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.account_not_configured',
      );
    }
    return this.client.forAccount({
      accessToken,
      phoneNumberId: account.phoneNumberId,
      wabaId: account.wabaId,
      appId: account.appId,
    });
  }

  appSecretOf(account: WaCampaignAccount): string | null {
    return this.secrets.decryptSafe(account.appSecretEncrypted);
  }

  async view(scope: WaCampaignScope): Promise<WaCampaignAccountDto | null> {
    const account = await this.find(scope);
    return account ? this.toView(account) : null;
  }

  /** Saves only after Meta accepted the token for this phone number id. */
  async save(
    scope: WaCampaignScope,
    dto: SaveWaCampaignAccountDto,
  ): Promise<WaCampaignAccountDto> {
    if (this.isManagedByEnv()) {
      throw new I18nConflictException('whatsapp.campaigns.managed_by_env');
    }
    const existing = await this.find(scope);
    const accessToken =
      dto.accessToken ??
      this.secrets.decryptSafe(existing?.accessTokenEncrypted);
    const appSecret =
      dto.appSecret ?? this.secrets.decryptSafe(existing?.appSecretEncrypted);
    if (!accessToken) {
      throw new I18nBadRequestException('whatsapp.campaigns.token_required');
    }
    if (!appSecret) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.app_secret_required',
      );
    }

    const owner = await this.findByPhoneNumberId(dto.phoneNumberId);
    if (owner && owner.id !== existing?.id) {
      throw new I18nConflictException('whatsapp.campaigns.number_in_use');
    }

    const api = this.client.forAccount({
      accessToken,
      phoneNumberId: dto.phoneNumberId,
      wabaId: dto.wabaId,
      appId: dto.appId ?? null,
    });
    const phone = await api.getPhoneNumber();
    if (!phone.ok) {
      this.logger.warn(`WhatsApp account check failed: ${phone.code}`);
      if (phone.network) {
        throw new I18nException(
          'whatsapp.campaigns.meta_unreachable',
          {},
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new I18nBadRequestException('whatsapp.campaigns.verify_failed', {
        reason: phone.userMessage ?? phone.code,
      });
    }
    // The token must also reach the WABA (templates live there).
    const templates = await api.listTemplates();
    if (!templates.ok) {
      this.logger.warn(`WhatsApp WABA check failed: ${templates.code}`);
      throw new I18nBadRequestException('whatsapp.campaigns.waba_failed', {
        reason: templates.code,
      });
    }
    // Without this subscription Meta sends no webhooks for the number.
    const subscribed = await api.subscribeApp();
    if (!subscribed.ok) {
      this.logger.warn(`WhatsApp app subscription failed: ${subscribed.code}`);
    }

    const verifyToken =
      this.secrets.decryptSafe(existing?.verifyTokenEncrypted) ??
      randomBytes(24).toString('base64url');
    const account = this.repository.create({
      ...existing,
      workspaceId: scope,
      wabaId: dto.wabaId,
      phoneNumberId: dto.phoneNumberId,
      appId: dto.appId ?? null,
      accessTokenEncrypted: this.secrets.encrypt(accessToken),
      appSecretEncrypted: this.secrets.encrypt(appSecret),
      verifyTokenEncrypted: this.secrets.encrypt(verifyToken),
      verifyTokenHash: hashVerifyToken(verifyToken),
      displayPhoneNumber: phone.displayPhoneNumber,
      verifiedName: phone.verifiedName,
      qualityRating: phone.qualityRating,
      dailyLimit: dto.dailyLimit ?? existing?.dailyLimit ?? 250,
      verifiedAt: new Date(),
    });
    const saved = await this.repository.save(account);
    return this.toView(saved);
  }

  async remove(scope: WaCampaignScope): Promise<void> {
    if (this.isManagedByEnv()) {
      throw new I18nConflictException('whatsapp.campaigns.managed_by_env');
    }
    await this.repository.delete({ workspaceId: scope ?? IsNull() });
  }

  async touchWebhook(accountId: string): Promise<void> {
    await this.repository.update(
      { id: accountId },
      { lastWebhookAt: new Date() },
    );
  }

  /** Template messages counted against the account's daily limit. */
  async sentLast24h(account: WaCampaignAccount): Promise<number> {
    const [row] = await this.dataSource.query<{ count: number }[]>(
      `SELECT (
         SELECT COUNT(*)::int FROM wa_campaign_recipients r
           JOIN wa_campaigns c ON c.id = r."campaign_id"
          WHERE c."workspace_id" IS NOT DISTINCT FROM $1
            AND (r.status = 'sending'
              OR (r.status IN ('sent', 'unknown') AND r."sent_at" > now() - interval '24 hours'))
       ) + (
         SELECT COUNT(*)::int FROM wa_replies p
          WHERE p."account_id" = $2 AND p."message_type" = 'template'
            AND p."created_at" > now() - interval '24 hours'
       ) AS count`,
      [account.workspaceId, account.id],
    );
    return row.count;
  }

  webhookUrl(): string {
    const origin = (
      this.config.get('API_PUBLIC_URL', { infer: true }) ?? ''
    ).replace(/\/+$/, '');
    // One app has one webhook URL: the invitation one forwards campaign events too.
    return this.isManagedByEnv()
      ? `${origin}/api/whatsapp/webhook`
      : `${origin}/api/wa-campaigns/webhook`;
  }

  private async toView(
    account: WaCampaignAccount,
  ): Promise<WaCampaignAccountDto> {
    const token = this.secrets.decryptSafe(account.accessTokenEncrypted);
    return {
      wabaId: account.wabaId,
      phoneNumberId: account.phoneNumberId,
      appId: account.appId,
      displayPhoneNumber: account.displayPhoneNumber,
      verifiedName: account.verifiedName,
      qualityRating: account.qualityRating,
      dailyLimit: account.dailyLimit,
      verifiedAt: account.verifiedAt,
      lastWebhookAt: account.lastWebhookAt,
      webhookUrl: this.webhookUrl(),
      managedByEnv: this.isManagedByEnv(),
      verifyToken: this.secrets.decryptSafe(account.verifyTokenEncrypted) ?? '',
      accessTokenPreview: this.secrets.mask(token) ?? '',
      hasAppSecret: !!this.secrets.decryptSafe(account.appSecretEncrypted),
      sentLast24h: await this.sentLast24h(account),
    };
  }
}
