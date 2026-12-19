import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BasePaginationDto } from '../support/pagination';
import type { InboundDetails } from '../entities/whatsapp-inbound.entity';
import type {
  WaCampaignDeliveryStatus,
  WaCampaignMediaState,
  WaCampaignReplyState,
} from '../enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true'
    ? true
    : value === false || value === 'false'
      ? false
      : value;

export class ConversationsQueryDto extends BasePaginationDto {
  @ApiPropertyOptional({
    description: 'Only conversations with unread messages.',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  unread?: boolean;
}

export class SendReplyDto {
  @ApiProperty({
    description: 'Client-generated per submit: a repeated submit sends once.',
  })
  @IsUUID()
  requestId!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  text!: string;
}

export class SendAttachmentDto {
  @ApiProperty()
  @IsUUID()
  requestId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1024)
  caption?: string;
}

export class SendTemplateDto {
  @ApiProperty()
  @IsUUID()
  requestId!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-z0-9_]{1,512}$/)
  name!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-zA-Z]{2,3}(_[a-zA-Z]{2,4})?$/)
  language!: string;

  @ApiProperty({
    type: [String],
    description: 'Body variables {{1}}…{{n}} in order.',
  })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(1024, { each: true })
  parameters!: string[];
}

export class StartConversationDto extends SendTemplateDto {
  @ApiProperty({
    description: 'Any form of the number; Saudi local numbers are accepted.',
  })
  @IsString()
  @MaxLength(30)
  phone!: string;
}

export interface InboxTemplateView {
  name: string;
  language: string;
  category: string;
  headerText: string | null;
  body: string;
  footer: string | null;
  buttons: string[];
  variables: number;
}

export interface InboxMediaView {
  id: string;
  state: WaCampaignMediaState;
  mimeType: string;
  fileName: string | null;
  sizeBytes: number | null;
}

export interface ConversationView {
  /** The number's digits, used in the conversation URLs. */
  id: string;
  phone: string;
  /** WhatsApp profile name, else the name from a campaign list. */
  name: string | null;
  lastAt: string;
  lastDirection: 'in' | 'out';
  lastMetaType: string | null;
  lastBody: string | null;
  unread: number;
  /** Until when free-form messages are accepted (24 h window); null when closed. */
  replyWindowClosesAt: string | null;
  /** The number stopped marketing messages from this sender. */
  optedOut: boolean;
}

export interface InboxMessageView {
  id: string;
  direction: 'in' | 'out';
  /** `inbound`, `reply` (a person or a test send) or `campaign`. */
  kind: 'inbound' | 'reply' | 'campaign';
  metaType: string | null;
  body: string | null;
  buttonPayload: string | null;
  state: WaCampaignReplyState | 'sent' | 'failed' | 'unknown' | null;
  deliveryStatus: WaCampaignDeliveryStatus | null;
  errorCode: string | null;
  sentByName: string | null;
  at: string;
  details: InboundDetails | null;
  media: InboxMediaView | null;
  templateName: string | null;
  templateCategory: string | null;
  campaignId: string | null;
  campaignName: string | null;
}

export interface ConversationDetail {
  conversation: ConversationView;
  messages: InboxMessageView[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}
