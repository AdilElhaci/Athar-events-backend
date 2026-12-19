import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { WaCampaignWebhookService } from './services/whatsapp-webhook.service';

const CHALLENGE = /^[\w-]{1,200}$/;

/**
 * Called by Meta only: one URL for every connected number. Each number's
 * settings page shows this URL and the number's own verify token.
 */
@ApiExcludeController()
@Controller('wa-campaigns/webhook')
@SkipThrottle()
export class WaCampaignWebhookController {
  constructor(private readonly webhooks: WaCampaignWebhookService) {}

  /** Subscription handshake: echo `hub.challenge` as plain text. */
  @Get()
  async verify(
    @Query('hub.mode') mode: unknown,
    @Query('hub.verify_token') token: unknown,
    @Query('hub.challenge') challenge: unknown,
    @Res() res: Response,
  ): Promise<void> {
    if (
      typeof challenge !== 'string' ||
      !CHALLENGE.test(challenge) ||
      !(await this.webhooks.verifyHandshake(mode, token))
    ) {
      res.status(HttpStatus.FORBIDDEN).end();
      return;
    }
    res.status(HttpStatus.OK).type('text/plain').send(challenge);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.webhooks.handle(req.rawBody, signature, body);
  }
}
