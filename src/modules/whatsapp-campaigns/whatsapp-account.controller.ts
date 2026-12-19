import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ResponseHelper } from './support/response';
import { ApiSuccessResponse } from './support/swagger';
import {
  SaveWaCampaignAccountDto,
  WaCampaignAccountDto,
} from './dto/whatsapp-account.dto';
import { WaCampaignScopeParam } from './guards/whatsapp-scope.decorator';
import { WaCampaignAccountsService } from './services/whatsapp-accounts.service';
import { AdminWaCampaignAccess } from './whatsapp-access';

/** The connected WhatsApp number of the caller's scope. */
abstract class WaCampaignAccountRoutes {
  constructor(protected readonly accounts: WaCampaignAccountsService) {}

  @Get()
  @ApiOperation({ summary: 'The connected number (null when none).' })
  @ApiSuccessResponse({ type: WaCampaignAccountDto, description: 'Account.' })
  async get(@WaCampaignScopeParam() scope: string | null) {
    return ResponseHelper.success(
      await this.accounts.view(scope),
      'whatsapp.campaigns.account_retrieved',
    );
  }

  @Put()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Connect or update the number (checked with Meta first).',
  })
  @ApiSuccessResponse({ type: WaCampaignAccountDto, description: 'Saved.' })
  async save(
    @WaCampaignScopeParam() scope: string | null,
    @Body() dto: SaveWaCampaignAccountDto,
  ) {
    return ResponseHelper.updated(
      await this.accounts.save(scope, dto),
      'whatsapp.campaigns.account_saved',
    );
  }

  @Delete()
  @ApiOperation({ summary: 'Disconnect the number.' })
  async remove(@WaCampaignScopeParam() scope: string | null) {
    await this.accounts.remove(scope);
    return ResponseHelper.deleted('whatsapp.campaigns.account_deleted');
  }
}

@ApiTags('Admin - WhatsApp Campaigns')
@Controller('admin/wa-campaigns/account')
@AdminWaCampaignAccess()
export class AdminWaCampaignAccountController extends WaCampaignAccountRoutes {
  constructor(accounts: WaCampaignAccountsService) {
    super(accounts);
  }
}
