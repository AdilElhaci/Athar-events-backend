import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { WaCampaignMediaState } from '../enums';

/**
 * Our copy of a file: a customer's image/video/audio/document (Meta's links
 * expire, so it is fetched once), a file sent from the inbox, or a campaign's
 * header image. Exactly one of inboundId / replyId / campaignId is set.
 */
@Entity({ name: 'wa_media' })
@Index('UQ_wa_media_inbound', ['inboundId'], { unique: true })
export class WaCampaignMedia {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @Column({ name: 'inbound_id', type: 'uuid', nullable: true })
  inboundId!: string | null;

  @Column({ name: 'reply_id', type: 'uuid', nullable: true })
  replyId!: string | null;

  @Column({ name: 'campaign_id', type: 'uuid', nullable: true })
  campaignId!: string | null;

  @Column({
    name: 'meta_media_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  metaMediaId!: string | null;

  @Column({ name: 'mime_type', type: 'varchar', length: 100 })
  mimeType!: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255, nullable: true })
  fileName!: string | null;

  @Column({ name: 'size_bytes', type: 'int', nullable: true })
  sizeBytes!: number | null;

  /** Never selected by default: lists must not load the bytes. */
  @Column({ name: 'data', type: 'bytea', nullable: true, select: false })
  data!: Buffer | null;

  @Column({
    name: 'state',
    type: 'enum',
    enum: WaCampaignMediaState,
    enumName: 'wa_media_state_enum',
    default: WaCampaignMediaState.PENDING,
  })
  state!: WaCampaignMediaState;

  @Column({ name: 'attempts', type: 'smallint', default: 0 })
  attempts!: number;

  @Column({
    name: 'claimed_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  claimedAt!: Date | null;

  @Column({ name: 'error_code', type: 'varchar', length: 60, nullable: true })
  errorCode!: string | null;

  @Column({
    name: 'stored_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  storedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;
}
