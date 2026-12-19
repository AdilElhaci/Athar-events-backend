import { WaCampaignStatus } from '../enums';

/** Allowed status transitions; anything else is rejected by the service. */
export const WHATSAPP_CAMPAIGN_TRANSITIONS: Record<
  WaCampaignStatus,
  WaCampaignStatus[]
> = {
  [WaCampaignStatus.DRAFT]: [
    WaCampaignStatus.SCHEDULED,
    WaCampaignStatus.SENDING,
  ],
  [WaCampaignStatus.SCHEDULED]: [
    WaCampaignStatus.DRAFT,
    WaCampaignStatus.SENDING,
    WaCampaignStatus.CANCELLED,
  ],
  [WaCampaignStatus.SENDING]: [
    WaCampaignStatus.PAUSED,
    WaCampaignStatus.COMPLETED,
    WaCampaignStatus.CANCELLED,
    WaCampaignStatus.FAILED,
  ],
  [WaCampaignStatus.PAUSED]: [
    WaCampaignStatus.SENDING,
    WaCampaignStatus.CANCELLED,
  ],
  [WaCampaignStatus.COMPLETED]: [],
  [WaCampaignStatus.CANCELLED]: [],
  [WaCampaignStatus.FAILED]: [],
};

/** Meta's customer-service window is 24 h from the last inbound message; keep a margin. */
export const REPLY_WINDOW_MS = 23 * 60 * 60 * 1000;

/** Exact-match texts (after normalising) that opt a number out of marketing. */
export const OPT_OUT_KEYWORDS = [
  'stop',
  'unsubscribe',
  'stop promotions',
  'ايقاف',
  'إيقاف',
  'الغاء',
  'إلغاء',
  'الغاء الاشتراك',
  'إلغاء الاشتراك',
  'ايقاف العروض',
  'إيقاف العروض',
];

/** Largest inbound file kept (Meta's own cap for video and audio). */
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
/** Outbound limits (Meta: images 5 MB; documents up to 100 MB, capped lower here). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 16 * 1024 * 1024;
