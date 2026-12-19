import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { BasePaginationDto as BaseSearchWithPaginateDto } from '../support/pagination';
import { WaCampaignStatus, WaCampaignRecipientStatus } from '../enums';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class BodyParameterDto {
  @ApiProperty({ enum: ['text', 'column'] })
  @IsIn(['text', 'column'])
  source!: 'text' | 'column';

  @ApiProperty({
    description:
      'Fixed text, or the Excel column name (`name` for the name column).',
  })
  @Transform(trim)
  @IsString()
  @Length(1, 1024)
  value!: string;
}

export class CreateWaCampaignDto {
  @ApiProperty({ example: 'عرض نهاية الأسبوع' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  name!: string;

  @ApiPropertyOptional({ description: 'Approved template name.' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9_]{1,512}$/)
  templateName?: string;

  @ApiPropertyOptional({ example: 'ar' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z]{2,3}(_[a-zA-Z]{2,4})?$/)
  templateLanguage?: string;

  @ApiPropertyOptional({ type: [BodyParameterDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => BodyParameterDto)
  bodyParameters?: BodyParameterDto[];
}

export class UpdateWaCampaignDto extends PartialType(CreateWaCampaignDto) {}

export class WaCampaignQueryDto extends BaseSearchWithPaginateDto {
  @ApiPropertyOptional({ enum: WaCampaignStatus })
  @IsOptional()
  @IsEnum(WaCampaignStatus)
  status?: WaCampaignStatus;
}

export class WaCampaignRecipientQueryDto extends BaseSearchWithPaginateDto {
  @ApiPropertyOptional({ enum: WaCampaignRecipientStatus })
  @IsOptional()
  @IsEnum(WaCampaignRecipientStatus)
  status?: WaCampaignRecipientStatus;
}

export class ScheduleWaCampaignDto {
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  scheduledAt!: Date;
}

export class TestWaCampaignDto {
  @ApiProperty({ type: [String], description: 'Up to 5 numbers.' })
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  phones!: string[];
}

export class WaCampaignStatsDto {
  @ApiProperty() total!: number;
  @ApiProperty() pending!: number;
  @ApiProperty() sending!: number;
  @ApiProperty() sent!: number;
  @ApiProperty() delivered!: number;
  @ApiProperty() read!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() skipped!: number;
  @ApiProperty() unknown!: number;
  @ApiProperty() replied!: number;
  @ApiProperty() progressPercent!: number;
  @ApiProperty({ enum: WaCampaignStatus }) status!: WaCampaignStatus;
  @ApiProperty({ nullable: true }) pausedReason!: string | null;
}

export class WaCampaignAudienceSummaryDto {
  @ApiProperty() recipients!: number;
  @ApiProperty({
    description: 'Numbers that stopped marketing from this sender.',
  })
  optedOut!: number;
  @ApiProperty({ type: [String], description: 'Columns usable as variables.' })
  columns!: string[];
}

export class WaCampaignImportReportDto {
  @ApiProperty() totalRows!: number;
  @ApiProperty() imported!: number;
  @ApiProperty() duplicates!: number;
  @ApiProperty() invalidCount!: number;
  @ApiProperty() invalid!: { row: number; value: string; reason: string }[];
}
