import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { WaCampaignDeliveryStatus, WaCampaignRecipientStatus } from '../enums';

@Entity({ name: 'wa_campaign_recipients' })
@Index('UQ_wa_campaign_recipients_campaign_phone', ['campaignId', 'phone'], {
  unique: true,
})
@Index('IDX_wa_campaign_recipients_campaign_status', ['campaignId', 'status'])
@Index('IDX_wa_campaign_recipients_provider_message_id', ['providerMessageId'])
export class WaCampaignRecipient {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId!: string;

  /** E.164 `+<digits>`. */
  @Column({ name: 'phone', type: 'varchar', length: 16 })
  phone!: string;

  @Column({ name: 'name', type: 'varchar', length: 200, nullable: true })
  name!: string | null;

  /** The row's other Excel columns (header → value), used by template variables. */
  @Column({ name: 'variables', type: 'jsonb', default: () => "'{}'" })
  variables!: Record<string, string>;

  @Column({
    name: 'status',
    type: 'enum',
    enum: WaCampaignRecipientStatus,
    enumName: 'wa_recipients_status_enum',
    default: WaCampaignRecipientStatus.PENDING,
  })
  status!: WaCampaignRecipientStatus;

  @Column({
    name: 'delivery_status',
    type: 'enum',
    enum: WaCampaignDeliveryStatus,
    enumName: 'wa_delivery_status_enum',
    default: WaCampaignDeliveryStatus.NONE,
  })
  deliveryStatus!: WaCampaignDeliveryStatus;

  @Column({ name: 'attempts', type: 'smallint', default: 0 })
  attempts!: number;

  /** A short code (`meta_131026`), never a payload. */
  @Column({ name: 'last_error', type: 'varchar', length: 60, nullable: true })
  lastError!: string | null;

  /** Meta's `wamid`; status webhooks and replies are matched on it. */
  @Column({
    name: 'provider_message_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  providerMessageId!: string | null;

  @Column({ name: 'sent_at', type: 'timestamp with time zone', nullable: true })
  sentAt!: Date | null;

  @Column({
    name: 'delivered_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  deliveredAt!: Date | null;

  @Column({ name: 'read_at', type: 'timestamp with time zone', nullable: true })
  readAt!: Date | null;

  @Column({
    name: 'failed_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  failedAt!: Date | null;

  /** First reply that quoted this message. */
  @Column({
    name: 'replied_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  repliedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;
}
