import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { WaCampaignDeliveryStatus, WaCampaignReplyState } from '../enums';

export type ReplyMessageType = 'text' | 'image' | 'document' | 'template';

/**
 * A message a person sent from the inbox: free text, an image or a PDF inside
 * the 24 h window, or an approved template at any time. Sent once per
 * `requestId`, never retried; `unknown` is shown as unconfirmed.
 */
@Entity({ name: 'wa_replies' })
@Index('UQ_wa_replies_request_id', ['requestId'], { unique: true })
@Index('IDX_wa_replies_account_phone', ['accountId', 'toPhone'])
@Index('IDX_wa_replies_provider_message_id', ['providerMessageId'])
export class WaCampaignReply {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @Column({ name: 'sent_by_user_id', type: 'uuid', nullable: true })
  sentByUserId!: string | null;

  /** Chosen by the client per submit; a repeated submit returns the first row. */
  @Column({ name: 'request_id', type: 'uuid' })
  requestId!: string;

  @Column({ name: 'to_phone', type: 'varchar', length: 16 })
  toPhone!: string;

  @Column({
    name: 'message_type',
    type: 'varchar',
    length: 20,
    default: 'text',
  })
  messageType!: ReplyMessageType;

  /** The text, a caption, or the template body with its variables filled in. */
  @Column({ name: 'body', type: 'text', nullable: true })
  body!: string | null;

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

  @Column({
    name: 'template_category',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  templateCategory!: string | null;

  @Column({
    name: 'state',
    type: 'enum',
    enum: WaCampaignReplyState,
    enumName: 'wa_replies_state_enum',
    default: WaCampaignReplyState.SENDING,
  })
  state!: WaCampaignReplyState;

  @Column({
    name: 'delivery_status',
    type: 'enum',
    enum: WaCampaignDeliveryStatus,
    enumName: 'wa_delivery_status_enum',
    default: WaCampaignDeliveryStatus.NONE,
  })
  deliveryStatus!: WaCampaignDeliveryStatus;

  @Column({
    name: 'provider_message_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  providerMessageId!: string | null;

  @Column({ name: 'error_code', type: 'varchar', length: 60, nullable: true })
  errorCode!: string | null;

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

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;
}
