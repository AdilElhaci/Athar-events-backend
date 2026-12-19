import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
/** An empty secret field means "keep the saved one". */
const emptyToUndefined = ({ value }: { value: unknown }) => {
  const v = typeof value === 'string' ? value.trim() : value;
  return v === '' ? undefined : v;
};

export class SaveWaCampaignAccountDto {
  @ApiProperty({ description: 'WhatsApp Business Account id.' })
  @Transform(trim)
  @Matches(/^\d{5,32}$/)
  wabaId!: string;

  @ApiProperty({ description: 'Phone number id (not the phone number).' })
  @Transform(trim)
  @Matches(/^\d{5,32}$/)
  phoneNumberId!: string;

  @ApiPropertyOptional({
    description: 'Meta app id; needed only to create image templates.',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Matches(/^\d{5,32}$/)
  appId?: string;

  @ApiPropertyOptional({
    description:
      'Permanent system-user token. Required the first time; empty keeps the saved one.',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(1024)
  accessToken?: string;

  @ApiPropertyOptional({
    description:
      'Meta app secret (signs webhooks). Required the first time; empty keeps the saved one.',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  appSecret?: string;

  @ApiPropertyOptional({
    description: 'Template messages per rolling 24 h (your Meta tier).',
    minimum: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  dailyLimit?: number;
}

export class WaCampaignAccountDto {
  @ApiProperty() wabaId!: string;
  @ApiProperty() phoneNumberId!: string;
  @ApiProperty({ nullable: true }) appId!: string | null;
  @ApiProperty({ nullable: true }) displayPhoneNumber!: string | null;
  @ApiProperty({ nullable: true }) verifiedName!: string | null;
  @ApiProperty({ nullable: true }) qualityRating!: string | null;
  @ApiProperty() dailyLimit!: number;
  @ApiProperty({ nullable: true }) verifiedAt!: Date | null;
  @ApiProperty({ nullable: true }) lastWebhookAt!: Date | null;
  @ApiProperty({ description: 'Paste into Meta → WhatsApp → Configuration.' })
  webhookUrl!: string;
  @ApiProperty({
    description: 'True when the invitation settings provide the number.',
  })
  managedByEnv!: boolean;
  @ApiProperty({ description: 'Paste into Meta next to the webhook URL.' })
  verifyToken!: string;
  @ApiProperty({ description: 'Masked token, e.g. ••••a1b2.' })
  accessTokenPreview!: string | null;
  @ApiProperty() hasAppSecret!: boolean;
  @ApiProperty({ description: 'Template messages sent in the last 24 h.' })
  sentLast24h!: number;
}
