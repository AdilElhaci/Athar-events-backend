import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { WaCampaignInboundType } from '../enums';

/** The structured part of a non-text message, already bounded by the webhook. */
export type InboundDetails =
  | {
      kind: 'location';
      latitude: number;
      longitude: number;
      name?: string;
      address?: string;
    }
  | { kind: 'contacts'; contacts: Array<{ name: string; phones: string[] }> }
  | { kind: 'reaction'; emoji: string | null; messageId: string | null };

/** One message a customer sent to a connected number (the inbox). */
@Entity({ name: 'wa_inbound' })
@Index('UQ_wa_inbound_provider_message_id', ['providerMessageId'], {
  unique: true,
})
@Index('IDX_wa_inbound_account_phone', ['accountId', 'fromPhone'])
export class WaCampaignInbound {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @Column({ name: 'provider_message_id', type: 'varchar', length: 128 })
  providerMessageId!: string;

  /** The message the customer replied to, when they used "reply". */
  @Column({
    name: 'context_message_id',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  contextMessageId!: string | null;

  /** `+<digits>`. */
  @Column({ name: 'from_phone', type: 'varchar', length: 16 })
  fromPhone!: string;

  /** The customer's WhatsApp profile name. */
  @Column({
    name: 'profile_name',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  profileName!: string | null;

  @Column({
    name: 'type',
    type: 'enum',
    enum: WaCampaignInboundType,
    enumName: 'wa_inbound_type_enum',
  })
  type!: WaCampaignInboundType;

  /** Meta's message type (`text`, `button`, `image`, …). */
  @Column({ name: 'meta_type', type: 'varchar', length: 20, nullable: true })
  metaType!: string | null;

  /** Text, button label or media caption; at most 4096 characters. */
  @Column({ name: 'body', type: 'text', nullable: true })
  body!: string | null;

  @Column({
    name: 'button_payload',
    type: 'varchar',
    length: 128,
    nullable: true,
  })
  buttonPayload!: string | null;

  @Column({ name: 'details', type: 'jsonb', nullable: true })
  details!: InboundDetails | null;

  /** The campaign whose message this replied to, when known. */
  @Column({ name: 'campaign_id', type: 'uuid', nullable: true })
  campaignId!: string | null;

  /** When someone opened the conversation; null = unread. */
  @Column({ name: 'seen_at', type: 'timestamp with time zone', nullable: true })
  seenAt!: Date | null;

  @CreateDateColumn({ name: 'received_at', type: 'timestamp with time zone' })
  receivedAt!: Date;
}
