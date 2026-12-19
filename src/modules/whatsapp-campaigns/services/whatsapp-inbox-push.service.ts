import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PushService } from '../../push/push.service';
import type { InboundDetails } from '../entities/whatsapp-inbound.entity';

/** One notification per conversation in this window; later ones replace it anyway. */
const COOLDOWN_MS = 30_000;
const PREVIEW_MAX = 120;

const TYPE_LABEL: Record<string, string> = {
  image: '📷 صورة',
  video: '🎥 فيديو',
  audio: '🎤 رسالة صوتية',
  document: '📄 ملف',
  sticker: 'ملصق',
  location: '📍 موقع',
  contacts: '👤 جهة اتصال',
};

interface Row {
  from_phone: string;
  profile_name: string | null;
  body: string | null;
  meta_type: string | null;
  details: InboundDetails | null;
  workspace_id: string | null;
}

/** The notification text: the message or caption, else what kind of message it is. */
export function previewOf(row: Pick<Row, 'body' | 'meta_type' | 'details'>) {
  const body = row.body?.replace(/\s+/g, ' ').trim();
  if (body)
    return body.length > PREVIEW_MAX
      ? `${body.slice(0, PREVIEW_MAX - 1)}…`
      : body;
  if (row.details?.kind === 'reaction')
    return `تفاعل ${row.details.emoji ?? ''}`.trim();
  return TYPE_LABEL[row.meta_type ?? ''] ?? 'رسالة جديدة';
}

/**
 * Tells the people who answer the inbox about a new message by Web Push:
 * platform admins for the platform number, the workspace's owners and
 * admins for a workspace number. Never throws; never logs a phone or a text.
 */
@Injectable()
export class WaCampaignInboxPushService {
  private readonly logger = new Logger(WaCampaignInboxPushService.name);
  private readonly lastSent = new Map<string, number>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly push: PushService,
  ) {}

  async onInbound(inboundId: string): Promise<void> {
    if (!this.push.publicKey()) return;
    try {
      const [row] = await this.dataSource.query<Row[]>(
        `SELECT i."from_phone" AS from_phone, i."profile_name" AS profile_name, i.body,
                i."meta_type" AS meta_type, i.details, a."workspace_id" AS workspace_id
           FROM wa_inbound i
           JOIN wa_accounts a ON a.id = i."account_id"
          WHERE i.id = $1 AND i."seen_at" IS NULL`,
        [inboundId],
      );
      if (!row) return;
      const digits = row.from_phone.replace(/^\+/, '');
      const key = digits;
      const now = Date.now();
      if (now - (this.lastSent.get(key) ?? 0) < COOLDOWN_MS) return;
      this.lastSent.set(key, now);
      if (this.lastSent.size > 5000) this.lastSent.clear();

      await this.push.sendToAdmins(
        {
          title: row.profile_name ?? row.from_phone,
          body: previewOf(row),
          url: `/dashboard/whatsapp-campaigns/inbox?c=${digits}`,
          tag: `wa-${digits}`,
        },
        `wa${digits}`.slice(0, 32),
      );
    } catch (error) {
      this.logger.warn(`Inbox push failed: ${(error as Error).name}`);
    }
  }
}
