import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { WaCampaignStatus } from '../enums';
import { WaCampaignLifecycleService } from '../services/whatsapp-campaign-lifecycle.service';
import { WaCampaignSenderService } from '../services/whatsapp-campaign-sender.service';
import { WaCampaignQueue } from '../support/queue';

const RECOVERY_EVERY_MS = 30_000;

/** Runs due launches and chunks; a sweep every 30 s re-arms work lost to a restart. */
@Injectable()
export class WaCampaignProcessor {
  private readonly logger = new Logger(WaCampaignProcessor.name);
  private readonly busy = new Set<string>();
  private ticking = false;
  private lastRecovery = 0;

  constructor(
    private readonly queue: WaCampaignQueue,
    private readonly lifecycle: WaCampaignLifecycleService,
    private readonly sender: WaCampaignSenderService,
    private readonly dataSource: DataSource,
  ) {}

  @Interval(2_000)
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      if (now - this.lastRecovery >= RECOVERY_EVERY_MS) {
        this.lastRecovery = now;
        await this.recover();
      }
      for (const id of this.queue.takeDueLaunches(now)) {
        await this.run(id, () => this.lifecycle.launchScheduled(id));
      }
      for (const id of this.queue.takeDueChunks(now)) {
        await this.run(id, () => this.sender.processChunk(id));
      }
    } finally {
      this.ticking = false;
    }
  }

  /** Re-arms sending campaigns with no pending chunk and scheduled launches with no timer. */
  private async recover(): Promise<void> {
    try {
      const sending: { id: string }[] = await this.dataSource.query(
        `SELECT id FROM wa_campaigns WHERE status = $1`,
        [WaCampaignStatus.SENDING],
      );
      for (const { id } of sending) {
        if (!this.busy.has(id) && !this.queue.hasChunk(id)) {
          await this.queue.enqueueChunk(id);
        }
      }
      const scheduled: { id: string; scheduledAt: Date | null }[] =
        await this.dataSource.query(
          `SELECT id, "scheduled_at" FROM wa_campaigns WHERE status = $1`,
          [WaCampaignStatus.SCHEDULED],
        );
      for (const row of scheduled) {
        if (!this.queue.hasLaunch(row.id) && row.scheduledAt) {
          await this.queue.scheduleLaunch(
            row.id,
            new Date(row.scheduledAt).getTime() - Date.now(),
          );
        }
      }
    } catch (error) {
      this.logger.warn(
        `WhatsApp campaign recovery failed: ${(error as Error).name}`,
      );
    }
  }

  private async run(id: string, job: () => Promise<void>): Promise<void> {
    if (this.busy.has(id)) return;
    this.busy.add(id);
    try {
      await job();
    } catch (error) {
      this.logger.error(
        `WhatsApp campaign job for ${id} failed: ${(error as Error).message}`,
      );
    } finally {
      this.busy.delete(id);
    }
  }
}
