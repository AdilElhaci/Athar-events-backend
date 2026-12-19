import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { BasePaginationDto } from './support/pagination';
import { ResponseHelper } from './support/response';
import type { UploadedFile as UploadedFileData } from './support/upload';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/auth.types';
import { MAX_DOCUMENT_BYTES } from './constants/whatsapp.constants';
import {
  ConversationsQueryDto,
  SendAttachmentDto,
  SendReplyDto,
  SendTemplateDto,
  StartConversationDto,
} from './dto/whatsapp-inbox.dto';
import { WaCampaignScopeParam } from './guards/whatsapp-scope.decorator';
import { WaCampaignInboxService } from './services/whatsapp-inbox.service';
import { WaCampaignMediaService } from './services/whatsapp-media.service';
import { WaCampaignOptOutsService } from './services/whatsapp-opt-outs.service';
import { utf8Name } from './utils/file-type';
import { sendFile } from './whatsapp-campaigns.controller';
import { AdminWaCampaignAccess } from './whatsapp-access';

const sentMessage = (state: string | null) =>
  state === 'unknown'
    ? 'whatsapp.campaigns.reply_unknown'
    : 'whatsapp.campaigns.reply_sent';

/** The inbox: one conversation per number; the id is the number's digits. */
abstract class WaCampaignInboxRoutes {
  constructor(
    protected readonly inbox: WaCampaignInboxService,
    protected readonly media: WaCampaignMediaService,
    protected readonly optOuts: WaCampaignOptOutsService,
  ) {}

  @Get('conversations')
  @ApiOperation({ summary: 'Latest first; filters: unread, search.' })
  async conversations(
    @WaCampaignScopeParam() scope: string | null,
    @Query() query: ConversationsQueryDto,
  ) {
    return ResponseHelper.paginated(
      await this.inbox.conversations(scope, query),
      'whatsapp.campaigns.conversations_retrieved',
    );
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Conversations with an unread message.' })
  async unreadCount(@WaCampaignScopeParam() scope: string | null) {
    return ResponseHelper.success({
      count: await this.inbox.unreadCount(scope),
    });
  }

  @Get('templates')
  @ApiOperation({ summary: 'Approved templates the inbox can send.' })
  async templates(@WaCampaignScopeParam() scope: string | null) {
    return ResponseHelper.success(
      await this.inbox.templates(scope),
      'whatsapp.campaigns.templates_retrieved',
    );
  }

  @Get('media/:id')
  @ApiOperation({ summary: 'The stored copy of a message file (raw bytes).' })
  async file(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    const account = await this.inbox.account(scope);
    sendFile(response, await this.media.file(id, account.id));
  }

  @Post('conversations')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start a conversation with a template.' })
  async start(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Body() dto: StartConversationDto,
  ) {
    const { phone, ...template } = dto;
    const id = this.inbox.conversationIdOf(phone);
    const message = await this.inbox.sendTemplate(scope, user.id, id, template);
    return ResponseHelper.success(
      { conversationId: id, message },
      sentMessage(message.state),
    );
  }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'Header and messages, newest first.' })
  async conversation(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
    @Query() { page, limit }: BasePaginationDto,
  ) {
    return ResponseHelper.success(
      await this.inbox.conversation(scope, id, page, limit),
      'whatsapp.campaigns.conversation_retrieved',
    );
  }

  @Post('conversations/:id/seen')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark the conversation read.' })
  async seen(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
  ) {
    await this.inbox.markSeen(scope, id);
    return ResponseHelper.success({ ok: true });
  }

  @Post('conversations/:id/replies')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Free text inside the 24 h window; sent once per requestId.',
  })
  async reply(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
    @Body() dto: SendReplyDto,
  ) {
    const message = await this.inbox.send(scope, user.id, id, dto);
    return ResponseHelper.success(message, sentMessage(message.state));
  }

  @Post('conversations/:id/attachments')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 4 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'An image (JPEG/PNG, 5 MB) or PDF (16 MB) inside the window.',
  })
  async attachment(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
    @Body() dto: SendAttachmentDto,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    const message = await this.inbox.sendAttachment(
      scope,
      user.id,
      id,
      dto,
      file && {
        buffer: file.buffer,
        originalname: utf8Name(file.originalname),
      },
    );
    return ResponseHelper.success(message, sentMessage(message.state));
  }

  @Post('conversations/:id/templates')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'An approved template, window open or not.' })
  async template(
    @CurrentUser() user: AuthenticatedUser,
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
    @Body() dto: SendTemplateDto,
  ) {
    const message = await this.inbox.sendTemplate(scope, user.id, id, dto);
    return ResponseHelper.success(message, sentMessage(message.state));
  }

  @Post('conversations/:id/opt-in')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'The customer asked to receive offers again: remove the opt-out.',
  })
  async optIn(
    @WaCampaignScopeParam() scope: string | null,
    @Param('id') id: string,
  ) {
    await this.optOuts.remove(
      `+${this.inbox.conversationIdOf(`+${id}`)}`,
      scope,
    );
    return ResponseHelper.success({ ok: true }, 'whatsapp.campaigns.opted_in');
  }
}

@ApiTags('Admin - WhatsApp Campaigns')
@Controller('admin/wa-campaigns/inbox')
@AdminWaCampaignAccess()
export class AdminWaCampaignInboxController extends WaCampaignInboxRoutes {
  constructor(
    inbox: WaCampaignInboxService,
    media: WaCampaignMediaService,
    optOuts: WaCampaignOptOutsService,
  ) {
    super(inbox, media, optOuts);
  }
}
