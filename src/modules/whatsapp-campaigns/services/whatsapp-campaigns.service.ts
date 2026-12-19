import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { paginateQuery } from '../support/pagination';
import type { PaginationResult } from '../support/pagination';
import {
  I18nBadRequestException,
  I18nConflictException,
  I18nNotFoundException,
} from '../support/errors';
import { WHATSAPP_CAMPAIGN_TRANSITIONS } from '../constants/whatsapp.constants';
import {
  CreateWaCampaignDto,
  UpdateWaCampaignDto,
  WaCampaignQueryDto,
  WaCampaignStatsDto,
  WaCampaignRecipientQueryDto,
} from '../dto/whatsapp-campaign.dto';
import {
  WaCampaignBodyParameter,
  WaCampaign,
} from '../entities/whatsapp-campaign.entity';
import { WaCampaignRecipient } from '../entities/whatsapp-campaign-recipient.entity';
import { WaCampaignStatus } from '../enums';
import { campaignSendable, variableCount } from '../utils/template-rules';
import {
  WaCampaignAccountsService,
  WaCampaignScope,
} from './whatsapp-accounts.service';
import { WaCampaignTemplatesService } from './whatsapp-templates.service';

type TransitionExtra = Partial<
  Pick<WaCampaign, 'scheduledAt' | 'startedAt' | 'completedAt' | 'pausedReason'>
>;

@Injectable()
export class WaCampaignsService {
  private readonly logger = new Logger(WaCampaignsService.name);

  constructor(
    @InjectRepository(WaCampaign)
    private readonly campaigns: Repository<WaCampaign>,
    @InjectRepository(WaCampaignRecipient)
    private readonly recipients: Repository<WaCampaignRecipient>,
    private readonly accounts: WaCampaignAccountsService,
    private readonly templates: WaCampaignTemplatesService,
  ) {}

  async create(
    userId: string,
    dto: CreateWaCampaignDto,
    scope: WaCampaignScope,
  ): Promise<WaCampaign> {
    const campaign = this.campaigns.create({
      name: dto.name,
      workspaceId: scope,
      createdById: userId,
      bodyParameters: dto.bodyParameters ?? [],
    });
    if (dto.templateName) {
      await this.applyTemplate(
        campaign,
        dto.templateName,
        dto.templateLanguage,
      );
    }
    return this.campaigns.save(campaign);
  }

  async findAll(
    query: WaCampaignQueryDto,
    scope: WaCampaignScope,
  ): Promise<PaginationResult<WaCampaign>> {
    const qb = this.campaigns
      .createQueryBuilder('campaign')
      .orderBy('campaign.createdAt', 'DESC');
    if (scope) qb.where('campaign.workspaceId = :scope', { scope });
    else qb.where('campaign.workspaceId IS NULL');
    if (query.search?.trim()) {
      qb.andWhere(
        '(LOWER(campaign.name) LIKE :search OR LOWER(campaign.templateName) LIKE :search)',
        { search: `%${query.search.trim().toLowerCase()}%` },
      );
    }
    if (query.status) {
      qb.andWhere('campaign.status = :status', { status: query.status });
    }
    return paginateQuery(qb, {
      page: query.page ?? 1,
      limit: query.limit ?? 10,
    });
  }

  /**
   * Without `scope` the lookup is unrestricted (queue workers). Callers on
   * behalf of a user pass their scope so another tenant's campaign is a 404.
   */
  async findOne(id: string, scope?: WaCampaignScope): Promise<WaCampaign> {
    const campaign = await this.campaigns.findOne({
      where:
        scope === undefined ? { id } : { id, workspaceId: scope ?? IsNull() },
    });
    if (!campaign) {
      throw new I18nNotFoundException('whatsapp.campaigns.not_found');
    }
    return campaign;
  }

  async update(id: string, dto: UpdateWaCampaignDto): Promise<WaCampaign> {
    const campaign = await this.findOne(id);
    this.assertEditable(campaign);
    if (dto.name !== undefined) campaign.name = dto.name;
    if (dto.bodyParameters !== undefined)
      campaign.bodyParameters = dto.bodyParameters;
    if (
      dto.templateName !== undefined &&
      (dto.templateName !== campaign.templateName ||
        (dto.templateLanguage ?? campaign.templateLanguage) !==
          campaign.templateLanguage)
    ) {
      await this.applyTemplate(
        campaign,
        dto.templateName,
        dto.templateLanguage,
      );
      // A new template has its own variables.
      if (dto.bodyParameters === undefined) campaign.bodyParameters = [];
    }
    return this.campaigns.save(campaign);
  }

  async remove(id: string): Promise<void> {
    const campaign = await this.findOne(id);
    this.assertEditable(campaign);
    await this.campaigns.delete({ id });
  }

  async findRecipients(
    id: string,
    query: WaCampaignRecipientQueryDto,
  ): Promise<PaginationResult<WaCampaignRecipient>> {
    const qb = this.recipients
      .createQueryBuilder('recipient')
      .where('recipient.campaignId = :id', { id })
      .orderBy('recipient.createdAt', 'ASC')
      .addOrderBy('recipient.id', 'ASC');
    const search = query.search?.trim();
    if (search) {
      qb.andWhere(
        '(recipient.phone LIKE :digits OR LOWER(recipient.name) LIKE :name)',
        {
          digits: `%${search.replace(/\D/g, '') || search}%`,
          name: `%${search.toLowerCase()}%`,
        },
      );
    }
    if (query.status) {
      qb.andWhere('recipient.status = :status', { status: query.status });
    }
    return paginateQuery(qb, {
      page: query.page ?? 1,
      limit: query.limit ?? 10,
    });
  }

  async getStats(id: string): Promise<WaCampaignStatsDto> {
    const campaign = await this.findOne(id);
    const [row] = await this.recipients.query<Record<string, number>[]>(
      `SELECT COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'sending')::int AS sending,
         COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE "delivery_status" IN ('delivered', 'read'))::int AS delivered,
         COUNT(*) FILTER (WHERE "delivery_status" = 'read')::int AS read,
         COUNT(*) FILTER (WHERE status = 'failed' OR "delivery_status" = 'failed')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'skipped_opted_out')::int AS skipped,
         COUNT(*) FILTER (WHERE status = 'unknown')::int AS unknown,
         COUNT(*) FILTER (WHERE "replied_at" IS NOT NULL)::int AS replied
       FROM wa_campaign_recipients WHERE "campaign_id" = $1`,
      [id],
    );
    const total = row.total;
    return {
      total,
      pending: row.pending,
      sending: row.sending,
      sent: row.sent,
      delivered: row.delivered,
      read: row.read,
      failed: row.failed,
      skipped: row.skipped,
      unknown: row.unknown,
      replied: row.replied,
      progressPercent:
        total === 0
          ? 0
          : Math.round(((total - row.pending - row.sending) / total) * 100),
      status: campaign.status,
      pausedReason: campaign.pausedReason,
    };
  }

  /** Copies the counters onto the campaign row (list pages read them). */
  async refreshCounters(campaignId: string): Promise<void> {
    await this.campaigns.query(
      `UPDATE wa_campaigns c SET
         "total_recipients" = s.total, "sent_count" = s.sent,
         "delivered_count" = s.delivered, "read_count" = s.read,
         "failed_count" = s.failed, "skipped_count" = s.skipped,
         "replied_count" = s.replied, "updated_at" = now()
       FROM (
         SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
           COUNT(*) FILTER (WHERE "delivery_status" IN ('delivered', 'read'))::int AS delivered,
           COUNT(*) FILTER (WHERE "delivery_status" = 'read')::int AS read,
           COUNT(*) FILTER (WHERE status IN ('failed', 'unknown') OR "delivery_status" = 'failed')::int AS failed,
           COUNT(*) FILTER (WHERE status = 'skipped_opted_out')::int AS skipped,
           COUNT(*) FILTER (WHERE "replied_at" IS NOT NULL)::int AS replied
         FROM wa_campaign_recipients WHERE "campaign_id" = $1
       ) s WHERE c.id = $1`,
      [campaignId],
    );
  }

  /**
   * Delivery, read and reply counts keep changing after sending ends (status
   * webhooks); the list page reads the row, so recent campaigns are refreshed.
   */
  @Interval('whatsapp-campaign-counters', 60_000)
  async refreshActive(): Promise<void> {
    try {
      const rows = await this.campaigns.query<{ id: string }[]>(
        `SELECT id FROM wa_campaigns
          WHERE status IN ('sending', 'paused')
             OR "completed_at" > now() - interval '3 days'`,
      );
      for (const { id } of rows) await this.refreshCounters(id);
    } catch (error) {
      this.logger.warn(`Counter refresh failed: ${(error as Error).message}`);
    }
  }

  async cancel(id: string): Promise<WaCampaign> {
    return this.transition(id, WaCampaignStatus.CANCELLED, {
      completedAt: new Date(),
    });
  }

  /**
   * Compare-and-set status change: the UPDATE only matches when the current
   * status permits the transition, so concurrent callers cannot both win.
   */
  async transition(
    id: string,
    to: WaCampaignStatus,
    extra: TransitionExtra = {},
    only?: WaCampaignStatus[],
  ): Promise<WaCampaign> {
    const from = (
      Object.keys(WHATSAPP_CAMPAIGN_TRANSITIONS) as WaCampaignStatus[]
    ).filter(
      (status) =>
        WHATSAPP_CAMPAIGN_TRANSITIONS[status].includes(to) &&
        (!only || only.includes(status)),
    );
    const result = await this.campaigns.update(
      { id, status: In(from) },
      { ...extra, status: to },
    );
    if (!result.affected) {
      await this.findOne(id);
      throw new I18nConflictException('whatsapp.campaigns.invalid_transition');
    }
    return this.findOne(id);
  }

  assertEditable(campaign: WaCampaign): void {
    if (campaign.status !== WaCampaignStatus.DRAFT) {
      throw new I18nBadRequestException('whatsapp.campaigns.not_editable');
    }
  }

  /** Everything a launch needs except the audience: template and variables. */
  assertContentReady(campaign: WaCampaign): void {
    if (!campaign.templateName || !campaign.templateBody) {
      throw new I18nBadRequestException('whatsapp.campaigns.no_template');
    }
    if (
      campaign.bodyParameters.length !== variableCount(campaign.templateBody)
    ) {
      throw new I18nBadRequestException('whatsapp.campaigns.variables_missing');
    }
    if (campaign.templateHeaderFormat === 'IMAGE' && !campaign.headerMediaId) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.header_image_missing',
      );
    }
  }

  /** Copies the template as Meta has it now; refuses one a campaign cannot send. */
  private async applyTemplate(
    campaign: WaCampaign,
    name: string,
    language?: string,
  ): Promise<void> {
    const account = await this.accounts.getReady(campaign.workspaceId);
    const all = await this.templates.fetch(account);
    const template =
      all.find(
        (t) => t.name === name && (!language || t.language === language),
      ) ?? null;
    if (!template || !campaignSendable(template)) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_not_sendable',
      );
    }
    campaign.templateName = template.name;
    campaign.templateLanguage = template.language;
    campaign.templateCategory = template.category.slice(0, 20);
    campaign.templateHeaderFormat = template.headerFormat ?? 'NONE';
    campaign.templateHeaderText = template.headerText;
    campaign.templateBody = template.body;
    campaign.templateFooter = template.footer;
    campaign.templateButtons = template.buttons;
  }
}

/** The value of each {{n}} for one recipient. */
export function resolveParameters(
  parameters: WaCampaignBodyParameter[],
  recipient: Pick<WaCampaignRecipient, 'name' | 'variables'>,
): string[] {
  return parameters.map((p) => {
    if (p.source === 'text') return p.value;
    if (p.value === 'name') return recipient.name ?? '';
    return recipient.variables?.[p.value] ?? '';
  });
}
