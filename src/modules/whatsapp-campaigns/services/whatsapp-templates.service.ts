import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  I18nBadRequestException,
  I18nConflictException,
  I18nException,
} from '../support/errors';
import { CreateWaCampaignTemplateDto } from '../dto/whatsapp-template.dto';
import { WaCampaignAccount } from '../entities/whatsapp-account.entity';
import { detectImageType } from '../utils/file-type';
import {
  bodyVariablesValid,
  campaignSendable,
  inboxSendable,
  plainLine,
} from '../utils/template-rules';
import {
  WaCampaignAccountsService,
  WaCampaignScope,
} from './whatsapp-accounts.service';
import { MessageTemplate, TemplateWriteOutcome } from './whatsapp-graph.client';

const SAMPLE_MAX_BYTES = 5 * 1024 * 1024;

export interface WaCampaignTemplateView extends MessageTemplate {
  /** A campaign can send it (approved, supported header and buttons). */
  campaignReady: boolean;
  /** The inbox can send it (no media header). */
  inboxReady: boolean;
}

export const unavailable = (key: string) =>
  new I18nException(key, {}, HttpStatus.SERVICE_UNAVAILABLE);

/** Message templates on the connected WABA, read from and written to Meta. */
@Injectable()
export class WaCampaignTemplatesService {
  private readonly logger = new Logger(WaCampaignTemplatesService.name);

  constructor(private readonly accounts: WaCampaignAccountsService) {}

  async list(scope: WaCampaignScope): Promise<WaCampaignTemplateView[]> {
    const account = await this.accounts.getReady(scope);
    const templates = await this.fetch(account);
    return templates
      .map((t) => ({
        ...t,
        campaignReady: campaignSendable(t),
        inboxReady: inboxSendable(t),
      }))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) || a.language.localeCompare(b.language),
      );
  }

  /** Templates as Meta reports them now; a paused or rejected one is never sent. */
  async fetch(account: WaCampaignAccount): Promise<MessageTemplate[]> {
    const result = await this.accounts.apiFor(account).listTemplates();
    if (!result.ok) {
      this.logger.warn(`Template list failed: ${result.code}`);
      throw unavailable('whatsapp.campaigns.templates_unavailable');
    }
    return result.templates;
  }

  /** Parses the multipart `payload` field; the global pipe does not see it. */
  async parseCreate(payload: unknown): Promise<CreateWaCampaignTemplateDto> {
    let raw: unknown;
    try {
      raw = typeof payload === 'string' ? JSON.parse(payload) : payload;
    } catch {
      throw new I18nBadRequestException('whatsapp.campaigns.template_invalid');
    }
    const dto = plainToInstance(CreateWaCampaignTemplateDto, raw ?? {});
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    if (errors.length) {
      throw new I18nBadRequestException('whatsapp.campaigns.template_invalid');
    }
    return dto;
  }

  async create(
    scope: WaCampaignScope,
    dto: CreateWaCampaignTemplateDto,
    sample?: { buffer: Buffer },
  ): Promise<{ id: string; status: string }> {
    const account = await this.accounts.getReady(scope);
    if (!plainLine(dto.headerText) || !plainLine(dto.footerText)) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_header_invalid',
      );
    }
    if (!bodyVariablesValid(dto.body, dto.bodyExamples)) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_variables_invalid',
      );
    }
    const api = this.accounts.apiFor(account);
    const image = dto.headerFormat === 'IMAGE';
    let headerImageHandle: string | undefined;
    if (image) {
      const type = sample?.buffer ? detectImageType(sample.buffer) : null;
      if (!sample?.buffer?.length || !type) {
        throw new I18nBadRequestException('whatsapp.campaigns.sample_required');
      }
      if (sample.buffer.length > SAMPLE_MAX_BYTES) {
        throw new I18nBadRequestException('whatsapp.campaigns.file_too_large');
      }
      const upload = await api.uploadTemplateSample(sample.buffer, type);
      if (!upload.ok) {
        this.logger.warn(`Template sample upload failed: ${upload.code}`);
        if (upload.reason === 'not_configured') {
          throw new I18nBadRequestException(
            'whatsapp.campaigns.app_id_missing',
          );
        }
        if (upload.reason === 'network') {
          throw unavailable('whatsapp.campaigns.meta_unreachable');
        }
        throw new I18nBadRequestException('whatsapp.campaigns.sample_failed');
      }
      headerImageHandle = upload.handle;
    }

    const result = await api.createTemplate({
      name: dto.name,
      language: dto.language,
      category: dto.category,
      headerText:
        dto.headerFormat === 'NONE' || image ? undefined : dto.headerText,
      headerImageHandle,
      body: dto.body,
      bodyExamples: dto.bodyExamples,
      footerText: dto.footerText,
      quickReplies: dto.quickReplies,
    });
    this.failIfNot(result, 'whatsapp.campaigns.template_create_failed');
    return result.ok
      ? { id: result.id, status: result.status }
      : { id: '', status: '' };
  }

  async remove(
    scope: WaCampaignScope,
    id: string,
    name: string,
  ): Promise<void> {
    const account = await this.accounts.getReady(scope);
    const result = await this.accounts.apiFor(account).deleteTemplate(id, name);
    this.failIfNot(result, 'whatsapp.campaigns.template_delete_failed');
  }

  private failIfNot(result: TemplateWriteOutcome, rejected: string): void {
    if (result.ok) return;
    this.logger.warn(`Template write failed: ${result.code}`);
    switch (result.reason) {
      case 'not_configured':
        throw new I18nBadRequestException(
          'whatsapp.campaigns.account_not_configured',
        );
      case 'network':
        throw unavailable('whatsapp.campaigns.meta_unreachable');
      case 'exists':
        throw new I18nConflictException('whatsapp.campaigns.template_exists');
      default:
        throw new I18nBadRequestException(rejected, {
          reason: result.userMessage ?? result.code,
        });
    }
  }
}
