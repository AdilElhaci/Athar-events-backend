import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ResponseHelper } from './support/response';
import type { UploadedFile as UploadedFileData } from './support/upload';
import { ApiSuccessResponse } from './support/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import {
  CreateWaCampaignDto,
  ScheduleWaCampaignDto,
  TestWaCampaignDto,
  UpdateWaCampaignDto,
  WaCampaignAudienceSummaryDto,
  WaCampaignQueryDto,
  WaCampaignStatsDto,
  WaCampaignImportReportDto,
  WaCampaignRecipientQueryDto,
} from './dto/whatsapp-campaign.dto';
import { WaCampaign } from './entities/whatsapp-campaign.entity';
import { WaCampaignScopeParam } from './guards/whatsapp-scope.decorator';
import { WaCampaignAudienceService } from './services/whatsapp-audience.service';
import { WaCampaignLifecycleService } from './services/whatsapp-campaign-lifecycle.service';
import { WaCampaignsService } from './services/whatsapp-campaigns.service';
import { StoredFile } from './services/whatsapp-media.service';
import { EXCEL_MIME_TYPE } from './utils/excel-phone-parser';
import { AdminWaCampaignAccess } from './whatsapp-access';

const fileBody = {
  schema: {
    type: 'object',
    properties: { file: { type: 'string', format: 'binary' } },
  },
};

export const sendFile = (response: Response, file: StoredFile): void => {
  response
    .set({
      'Content-Type': file.contentType,
      'Content-Disposition': `${file.inline ? 'inline' : 'attachment'}; filename="file"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    })
    .send(file.data);
};

/**
 * Campaign routes. Every `:id` route resolves the campaign within the
 * caller's scope first, so another tenant's id answers 404.
 */
abstract class WaCampaignRoutes {
  constructor(
    protected readonly service: WaCampaignsService,
    protected readonly audience: WaCampaignAudienceService,
    protected readonly lifecycle: WaCampaignLifecycleService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a WhatsApp campaign draft' })
  @ApiSuccessResponse({ type: WaCampaign, description: 'Draft created.' })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Body() dto: CreateWaCampaignDto,
  ) {
    return ResponseHelper.created(
      await this.service.create(user.id, dto, scope),
      'whatsapp.campaigns.created',
    );
  }

  @Get()
  @ApiOperation({ summary: 'List campaigns' })
  async findAll(
    @WaCampaignScopeParam() scope: string | null,
    @Query() query: WaCampaignQueryDto,
  ) {
    return ResponseHelper.paginated(
      await this.service.findAll(query, scope),
      'whatsapp.campaigns.retrieved',
    );
  }

  @Get('audience-template')
  @ApiOperation({
    summary: 'Download the Excel template (phone, name, extra columns)',
  })
  async template(@Res() response: Response): Promise<void> {
    const buffer = await this.audience.template();
    response
      .set({
        'Content-Type': EXCEL_MIME_TYPE,
        'Content-Disposition':
          'attachment; filename="whatsapp-campaign-recipients.xlsx"',
      })
      .send(buffer);
  }

  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Get a campaign' })
  async findOne(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return ResponseHelper.success(
      await this.service.findOne(id, scope),
      'whatsapp.campaigns.retrieved_one',
    );
  }

  @Patch(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Edit a draft (name, template, variables)' })
  async update(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWaCampaignDto,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.service.update(id, dto),
      'whatsapp.campaigns.updated',
    );
  }

  @Delete(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Delete a draft' })
  async remove(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    await this.service.remove(id);
    return ResponseHelper.deleted('whatsapp.campaigns.deleted');
  }

  @Get(':id/recipients')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Recipients and their delivery status' })
  async recipients(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: WaCampaignRecipientQueryDto,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.paginated(
      await this.service.findRecipients(id, query),
      'whatsapp.campaigns.recipients_retrieved',
    );
  }

  @Get(':id/stats')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Sending progress, deliveries, reads and replies' })
  @ApiSuccessResponse({ type: WaCampaignStatsDto, description: 'Stats.' })
  async stats(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.success(
      await this.service.getStats(id),
      'whatsapp.campaigns.stats_retrieved',
    );
  }

  @Post(':id/audience/excel')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Import numbers from an .xlsx file (draft only)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody(fileBody)
  @ApiSuccessResponse({
    type: WaCampaignImportReportDto,
    description: 'Report.',
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  async importExcel(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.success(
      await this.audience.importExcel(id, file),
      'whatsapp.campaigns.audience_imported',
    );
  }

  @Delete(':id/audience')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Remove every number (draft only)' })
  async clearAudience(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    await this.audience.clear(id);
    return ResponseHelper.deleted('whatsapp.campaigns.audience_cleared');
  }

  @Get(':id/audience/summary')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Audience counts and variable columns' })
  @ApiSuccessResponse({
    type: WaCampaignAudienceSummaryDto,
    description: 'Summary.',
  })
  async audienceSummary(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.success(
      await this.audience.summary(id),
      'whatsapp.campaigns.audience_summary',
    );
  }

  @Post(':id/header-image')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    summary: 'Image for an IMAGE-header template (JPEG/PNG, 5 MB)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(fileBody)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  async setHeaderImage(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.audience.setHeaderImage(id, file),
      'whatsapp.campaigns.header_image_saved',
    );
  }

  @Get(':id/header-image')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'The stored header image (raw bytes)' })
  async headerImage(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.service.findOne(id, scope);
    sendFile(response, await this.audience.headerImage(id));
  }

  @Post(':id/test')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Send the message to up to 5 test numbers' })
  async test(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TestWaCampaignDto,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.success(
      await this.lifecycle.sendTest(id, user.id, dto.phones),
      'whatsapp.campaigns.test_sent',
    );
  }

  @Post(':id/send')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Launch now' })
  async send(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.launchNow(id),
      'whatsapp.campaigns.launched',
    );
  }

  @Post(':id/schedule')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Schedule (max ~24 days ahead)' })
  async schedule(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleWaCampaignDto,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.schedule(id, dto.scheduledAt),
      'whatsapp.campaigns.scheduled',
    );
  }

  @Post(':id/unschedule')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Return a scheduled campaign to draft' })
  async unschedule(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.unschedule(id),
      'whatsapp.campaigns.unscheduled',
    );
  }

  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Pause sending' })
  async pause(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.pause(id),
      'whatsapp.campaigns.paused',
    );
  }

  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Resume a paused campaign' })
  async resume(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.resume(id),
      'whatsapp.campaigns.resumed',
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({ summary: 'Cancel (scheduled, sending or paused)' })
  async cancel(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(id, scope);
    return ResponseHelper.updated(
      await this.lifecycle.cancel(id),
      'whatsapp.campaigns.cancelled',
    );
  }
}

@ApiTags('Admin - WhatsApp Campaigns')
@Controller('admin/wa-campaigns/campaigns')
@AdminWaCampaignAccess()
export class AdminWaCampaignsController extends WaCampaignRoutes {
  constructor(
    service: WaCampaignsService,
    audience: WaCampaignAudienceService,
    lifecycle: WaCampaignLifecycleService,
  ) {
    super(service, audience, lifecycle);
  }
}
