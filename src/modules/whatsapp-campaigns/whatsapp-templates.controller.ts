import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { I18nBadRequestException } from './support/errors';
import { ResponseHelper } from './support/response';
import type { UploadedFile as UploadedFileData } from './support/upload';
import { DeleteWaCampaignTemplateDto } from './dto/whatsapp-template.dto';
import { WaCampaignScopeParam } from './guards/whatsapp-scope.decorator';
import { WaCampaignTemplatesService } from './services/whatsapp-templates.service';
import { AdminWaCampaignAccess } from './whatsapp-access';

const META_ID = /^\d{1,32}$/;

/** Message templates of the connected WABA, as Meta has them. */
abstract class WaCampaignTemplateRoutes {
  constructor(protected readonly templates: WaCampaignTemplatesService) {}

  @Get()
  @ApiOperation({ summary: 'Templates as Meta reports them now.' })
  async list(@WaCampaignScopeParam() scope: string | null) {
    return ResponseHelper.success(
      await this.templates.list(scope),
      'whatsapp.campaigns.templates_retrieved',
    );
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Submit a template for Meta review. Multipart: `payload` (JSON) and, for an image header, `sample`.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        payload: {
          type: 'string',
          description: 'CreateWaCampaignTemplateDto as JSON',
        },
        sample: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('sample', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 },
    }),
  )
  async create(
    @WaCampaignScopeParam() scope: string | null,
    @Body('payload') payload: unknown,
    @UploadedFile() sample: UploadedFileData | undefined,
  ) {
    const dto = await this.templates.parseCreate(payload);
    return ResponseHelper.created(
      await this.templates.create(scope, dto, sample),
      'whatsapp.campaigns.template_created',
    );
  }

  @Delete(':id')
  @ApiOperation({
    summary:
      'Delete one template (Meta id + name); the name is blocked 30 days.',
  })
  async remove(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
    @Query() query: DeleteWaCampaignTemplateDto,
  ) {
    if (!META_ID.test(id)) {
      throw new I18nBadRequestException(
        'whatsapp.campaigns.template_not_found',
      );
    }
    await this.templates.remove(scope, id, query.name);
    return ResponseHelper.deleted('whatsapp.campaigns.template_deleted');
  }
}

@ApiTags('Admin - WhatsApp Campaigns')
@Controller('admin/wa-campaigns/templates')
@AdminWaCampaignAccess()
export class AdminWaCampaignTemplatesController extends WaCampaignTemplateRoutes {
  constructor(templates: WaCampaignTemplatesService) {
    super(templates);
  }
}
