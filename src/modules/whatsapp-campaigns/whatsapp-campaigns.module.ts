import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { PushModule } from '../push/push.module';
import { WaCampaignAccount } from './entities/whatsapp-account.entity';
import { WaCampaignRecipient } from './entities/whatsapp-campaign-recipient.entity';
import { WaCampaign } from './entities/whatsapp-campaign.entity';
import { WaCampaignInbound } from './entities/whatsapp-inbound.entity';
import { WaCampaignMedia } from './entities/whatsapp-media.entity';
import { WaCampaignOptOut } from './entities/whatsapp-opt-out.entity';
import { WaCampaignReply } from './entities/whatsapp-reply.entity';
import { WaCampaignProcessor } from './processors/whatsapp-campaign.processor';
import { WaCampaignAccountsService } from './services/whatsapp-accounts.service';
import { WaCampaignAudienceService } from './services/whatsapp-audience.service';
import { WaCampaignLifecycleService } from './services/whatsapp-campaign-lifecycle.service';
import { WaCampaignSenderService } from './services/whatsapp-campaign-sender.service';
import { WaCampaignsService } from './services/whatsapp-campaigns.service';
import {
  HttpWaCampaignClient,
  WaCampaignClient,
} from './services/whatsapp-graph.client';
import { WaCampaignInboxPushService } from './services/whatsapp-inbox-push.service';
import { WaCampaignInboxService } from './services/whatsapp-inbox.service';
import { WaCampaignMediaService } from './services/whatsapp-media.service';
import { WaCampaignOptOutsService } from './services/whatsapp-opt-outs.service';
import { WaCampaignTemplatesService } from './services/whatsapp-templates.service';
import { WaCampaignWebhookService } from './services/whatsapp-webhook.service';
import { AdminWaCampaignAccountController } from './whatsapp-account.controller';
import { AdminWaCampaignsController } from './whatsapp-campaigns.controller';
import { AdminWaCampaignInboxController } from './whatsapp-inbox.controller';
import { AdminWaCampaignTemplatesController } from './whatsapp-templates.controller';
import { WaCampaignQueue } from './support/queue';
import { WaCampaignSecretService } from './support/secret.service';
import { WaCampaignWebhookController } from './whatsapp-webhook.controller';

@Module({
  imports: [
    AuthModule,
    PushModule,
    TypeOrmModule.forFeature([
      WaCampaignAccount,
      WaCampaign,
      WaCampaignRecipient,
      WaCampaignOptOut,
      WaCampaignInbound,
      WaCampaignReply,
      WaCampaignMedia,
    ]),
  ],
  controllers: [
    WaCampaignWebhookController,
    AdminWaCampaignAccountController,
    AdminWaCampaignTemplatesController,
    AdminWaCampaignsController,
    AdminWaCampaignInboxController,
  ],
  providers: [
    { provide: WaCampaignClient, useClass: HttpWaCampaignClient },
    WaCampaignAccountsService,
    WaCampaignTemplatesService,
    WaCampaignOptOutsService,
    WaCampaignsService,
    WaCampaignMediaService,
    WaCampaignAudienceService,
    WaCampaignSenderService,
    WaCampaignLifecycleService,
    WaCampaignInboxService,
    WaCampaignInboxPushService,
    WaCampaignWebhookService,
    WaCampaignProcessor,
    WaCampaignQueue,
    WaCampaignSecretService,
  ],
  exports: [WaCampaignWebhookService],
})
export class WaCampaignsModule {}
