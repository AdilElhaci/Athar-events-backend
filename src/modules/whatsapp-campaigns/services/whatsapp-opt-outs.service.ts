import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WaCampaignOptOutReason } from '../enums';
import type { WaCampaignScope } from './whatsapp-accounts.service';

/** Numbers that stopped marketing from a sender; campaigns skip them. */
@Injectable()
export class WaCampaignOptOutsService {
  constructor(private readonly dataSource: DataSource) {}

  async isOptedOut(phone: string, scope: WaCampaignScope): Promise<boolean> {
    const rows = await this.dataSource.query<unknown[]>(
      `SELECT 1 FROM wa_opt_outs
        WHERE phone = $1 AND "workspace_id" IS NOT DISTINCT FROM $2 LIMIT 1`,
      [phone, scope],
    );
    return rows.length > 0;
  }

  /** Idempotent: the first reason is kept. */
  async optOut(
    phone: string,
    scope: WaCampaignScope,
    reason: WaCampaignOptOutReason,
    campaignId: string | null = null,
  ): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO wa_opt_outs ("workspace_id", phone, reason, "campaign_id")
       SELECT $1::uuid, $2::varchar, $3::wa_opt_outs_reason_enum, $4::uuid
        WHERE NOT EXISTS (
          SELECT 1 FROM wa_opt_outs
           WHERE phone = $2::varchar AND "workspace_id" IS NOT DISTINCT FROM $1::uuid)
        ON CONFLICT DO NOTHING`,
      [scope, phone, reason, campaignId],
    );
  }

  /** The owner put the number back (it asked to receive offers again). */
  async remove(phone: string, scope: WaCampaignScope): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM wa_opt_outs
        WHERE phone = $1 AND "workspace_id" IS NOT DISTINCT FROM $2`,
      [phone, scope],
    );
  }
}
