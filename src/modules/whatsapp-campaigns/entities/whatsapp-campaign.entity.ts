import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { WaCampaignStatus } from '../enums';

/** Where one template variable {{n}} takes its value from. */
export type WaCampaignBodyParameter =
  { source: 'text'; value: string } | { source: 'column'; value: string };

/**
 * A WhatsApp marketing campaign: one approved template sent to an imported
 * list of numbers. `workspaceId` NULL = a platform campaign sent from the
 * platform number. The template is copied when chosen so the preview and the
 * report keep showing what was sent.
 */
@Entity({ name: 'wa_campaigns' })
@Index('IDX_wa_campaigns_status_scheduled_at', ['status', 'scheduledAt'])
@Index('IDX_wa_campaigns_workspace_created_at', ['workspaceId', 'createdAt'])
export class WaCampaign {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'workspace_id', type: 'uuid', nullable: true })
  workspaceId!: string | null;

  @Column({ name: 'name', type: 'varchar', length: 150 })
  name!: string;

  @Column({
    name: 'template_name',
    type: 'varchar',
    length: 512,
    nullable: true,
  })
  templateName!: string | null;

  @Column({
    name: 'template_language',
    type: 'varchar',
    length: 15,
    nullable: true,
  })
  templateLanguage!: string | null;

  /** MARKETING or UTILITY as Meta classified it; Meta prices by it. */
  @Column({
    name: 'template_category',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  templateCategory!: string | null;

  /** NONE, TEXT or IMAGE. */
  @Column({
    name: 'template_header_format',
    type: 'varchar',
    length: 10,
    nullable: true,
  })
  templateHeaderFormat!: string | null;

  @Column({
    name: 'template_header_text',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  templateHeaderText!: string | null;

  @Column({ name: 'template_body', type: 'text', nullable: true })
  templateBody!: string | null;

  @Column({
    name: 'template_footer',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  templateFooter!: string | null;

  @Column({ name: 'template_buttons', type: 'jsonb', default: () => "'[]'" })
  templateButtons!: string[];

  /** One entry per body variable, in order. */
  @Column({ name: 'body_parameters', type: 'jsonb', default: () => "'[]'" })
  bodyParameters!: WaCampaignBodyParameter[];

  /** Our stored copy of the header image (wa_media), for IMAGE templates. */
  @Column({ name: 'header_media_id', type: 'uuid', nullable: true })
  headerMediaId!: string | null;

  /** Meta's id for that image, uploaded once at launch (valid 30 days). */
  @Column({
    name: 'header_meta_media_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  headerMetaMediaId!: string | null;

  @Column({
    name: 'header_meta_media_uploaded_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  headerMetaMediaUploadedAt!: Date | null;

  @Column({
    name: 'status',
    type: 'enum',
    enum: WaCampaignStatus,
    enumName: 'wa_campaigns_status_enum',
    default: WaCampaignStatus.DRAFT,
  })
  status!: WaCampaignStatus;

  /** Why a running campaign stopped by itself (a Meta account or template problem). */
  @Column({
    name: 'paused_reason',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  pausedReason!: string | null;

  @Column({
    name: 'scheduled_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  scheduledAt!: Date | null;

  @Column({
    name: 'started_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  startedAt!: Date | null;

  @Column({
    name: 'completed_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  completedAt!: Date | null;

  @Column({ name: 'total_recipients', type: 'int', default: 0 })
  totalRecipients!: number;

  @Column({ name: 'sent_count', type: 'int', default: 0 })
  sentCount!: number;

  @Column({ name: 'delivered_count', type: 'int', default: 0 })
  deliveredCount!: number;

  @Column({ name: 'read_count', type: 'int', default: 0 })
  readCount!: number;

  @Column({ name: 'failed_count', type: 'int', default: 0 })
  failedCount!: number;

  @Column({ name: 'skipped_count', type: 'int', default: 0 })
  skippedCount!: number;

  @Column({ name: 'replied_count', type: 'int', default: 0 })
  repliedCount!: number;

  @Column({ name: 'created_by_id', type: 'uuid' })
  createdById!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;
}
