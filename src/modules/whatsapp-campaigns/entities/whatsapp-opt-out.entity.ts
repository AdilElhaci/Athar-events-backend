import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { WaCampaignOptOutReason } from '../enums';

/**
 * A number that stopped marketing from one sender (a workspace, or the
 * platform when `workspaceId` is NULL). Campaigns skip it; the inbox still
 * works, so a customer who wrote first can be answered.
 */
@Entity({ name: 'wa_opt_outs' })
export class WaCampaignOptOut {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'workspace_id', type: 'uuid', nullable: true })
  workspaceId!: string | null;

  @Column({ name: 'phone', type: 'varchar', length: 16 })
  phone!: string;

  @Column({
    name: 'reason',
    type: 'enum',
    enum: WaCampaignOptOutReason,
    enumName: 'wa_opt_outs_reason_enum',
  })
  reason!: WaCampaignOptOutReason;

  @Column({ name: 'campaign_id', type: 'uuid', nullable: true })
  campaignId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;
}
