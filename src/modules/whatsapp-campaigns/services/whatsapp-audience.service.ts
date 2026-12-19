import { Injectable } from '@nestjs/common';
import { WA_CAMPAIGN } from '../support/campaign-config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { I18nBadRequestException } from '../support/errors';
import type { UploadedFile as UploadedFileData } from '../support/upload';
import { MAX_IMAGE_BYTES } from '../constants/whatsapp.constants';
import {
  WaCampaignAudienceSummaryDto,
  WaCampaignImportReportDto,
} from '../dto/whatsapp-campaign.dto';
import { WaCampaign } from '../entities/whatsapp-campaign.entity';
import { WaCampaignRecipient } from '../entities/whatsapp-campaign-recipient.entity';
import {
  buildPhoneTemplate,
  EXCEL_MIME_TYPE,
  parsePhoneSheet,
} from '../utils/excel-phone-parser';
import { detectImageType, utf8Name } from '../utils/file-type';
import { WaCampaignAccountsService } from './whatsapp-accounts.service';
import { WaCampaignsService } from './whatsapp-campaigns.service';
import { StoredFile, WaCampaignMediaService } from './whatsapp-media.service';

const INSERT_CHUNK = 1000;

/** The campaign's list of numbers (from Excel) and its header image. */
@Injectable()
export class WaCampaignAudienceService {
  constructor(
    @InjectRepository(WaCampaign)
    private readonly campaignRepo: Repository<WaCampaign>,
    @InjectRepository(WaCampaignRecipient)
    private readonly recipients: Repository<WaCampaignRecipient>,
    private readonly dataSource: DataSource,
    private readonly campaigns: WaCampaignsService,
    private readonly accounts: WaCampaignAccountsService,
    private readonly media: WaCampaignMediaService,
  ) {}

  template(): Promise<Buffer> {
    return buildPhoneTemplate();
  }

  async importExcel(
    campaignId: string,
    file: UploadedFileData | undefined,
  ): Promise<WaCampaignImportReportDto> {
    const campaign = await this.campaigns.findOne(campaignId);
    this.campaigns.assertEditable(campaign);
    if (!file?.buffer?.length) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.excel_missing_file',
      );
    }
    const isXlsx =
      file.originalname.toLowerCase().endsWith('.xlsx') &&
      (file.mimetype === EXCEL_MIME_TYPE ||
        file.mimetype === 'application/octet-stream');
    if (!isXlsx) {
      throw new I18nBadRequestException('whatsapp.campaigns.excel_not_xlsx');
    }
    const parsed = await parsePhoneSheet(file.buffer, WA_CAMPAIGN.maxRows);

    const before = await this.recipients.countBy({ campaignId });
    for (let i = 0; i < parsed.valid.length; i += INSERT_CHUNK) {
      await this.recipients
        .createQueryBuilder()
        .insert()
        .values(
          parsed.valid.slice(i, i + INSERT_CHUNK).map((row) => ({
            campaignId,
            phone: row.phone,
            name: row.name,
            variables: row.variables,
          })),
        )
        .orIgnore()
        .execute();
    }
    const imported = (await this.recipients.countBy({ campaignId })) - before;
    await this.campaigns.refreshCounters(campaignId);
    return {
      totalRows: parsed.totalRows,
      imported,
      duplicates: parsed.duplicates + (parsed.valid.length - imported),
      invalidCount: parsed.invalid.length,
      invalid: parsed.invalid.slice(0, 100),
    };
  }

  async clear(campaignId: string): Promise<void> {
    const campaign = await this.campaigns.findOne(campaignId);
    this.campaigns.assertEditable(campaign);
    await this.recipients.delete({ campaignId });
    await this.campaigns.refreshCounters(campaignId);
  }

  async summary(campaignId: string): Promise<WaCampaignAudienceSummaryDto> {
    const campaign = await this.campaigns.findOne(campaignId);
    const [counts] = await this.dataSource.query<
      { recipients: number; optedOut: number }[]
    >(
      `SELECT COUNT(*)::int AS recipients,
         COUNT(*) FILTER (WHERE EXISTS (
           SELECT 1 FROM wa_opt_outs o
            WHERE o.phone = r.phone AND o."workspace_id" IS NOT DISTINCT FROM $2
         ))::int AS "optedOut"
       FROM wa_campaign_recipients r WHERE r."campaign_id" = $1`,
      [campaignId, campaign.workspaceId],
    );
    // Column names from a sample of rows: every row of one file has the same set.
    const columns = await this.dataSource.query<{ key: string }[]>(
      `SELECT DISTINCT jsonb_object_keys(variables) AS key FROM (
         SELECT variables FROM wa_campaign_recipients
          WHERE "campaign_id" = $1 LIMIT 200) s
       ORDER BY key`,
      [campaignId],
    );
    return {
      recipients: counts.recipients,
      optedOut: counts.optedOut,
      columns: columns.map((c) => c.key),
    };
  }

  /** Marks opted-out numbers before sending starts. */
  async skipOptedOut(campaign: WaCampaign): Promise<void> {
    await this.dataSource.query(
      `UPDATE wa_campaign_recipients r
          SET status = 'skipped_opted_out', "updated_at" = now()
        WHERE r."campaign_id" = $1 AND r.status = 'pending'
          AND EXISTS (
            SELECT 1 FROM wa_opt_outs o
             WHERE o.phone = r.phone AND o."workspace_id" IS NOT DISTINCT FROM $2)`,
      [campaign.id, campaign.workspaceId],
    );
  }

  /** The image sent in the header of an IMAGE template (JPEG or PNG, 5 MB). */
  async setHeaderImage(
    campaignId: string,
    file: UploadedFileData | undefined,
  ): Promise<WaCampaign> {
    const campaign = await this.campaigns.findOne(campaignId);
    this.campaigns.assertEditable(campaign);
    const type = file?.buffer?.length ? detectImageType(file.buffer) : null;
    if (!file || !type) {
      throw new I18nBadRequestException('whatsapp.campaigns.image_invalid');
    }
    if (file.buffer.length > MAX_IMAGE_BYTES) {
      throw new I18nBadRequestException('whatsapp.campaigns.file_too_large');
    }
    const account = await this.accounts.getReady(campaign.workspaceId);
    await this.media.removeCampaignMedia(campaignId);
    const mediaId = await this.media.storeUploaded(
      { accountId: account.id, campaignId },
      {
        data: file.buffer,
        mimeType: type,
        fileName: utf8Name(file.originalname) ?? 'header',
      },
    );
    await this.campaignRepo.update(
      { id: campaignId },
      {
        headerMediaId: mediaId,
        headerMetaMediaId: null,
        headerMetaMediaUploadedAt: null,
      },
    );
    return this.campaigns.findOne(campaignId);
  }

  async headerImage(campaignId: string): Promise<StoredFile> {
    const campaign = await this.campaigns.findOne(campaignId);
    if (!campaign.headerMediaId) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.header_image_missing',
      );
    }
    return this.media.campaignFile(campaign.headerMediaId, campaignId);
  }
}
