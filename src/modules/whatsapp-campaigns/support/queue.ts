import { Injectable } from '@nestjs/common';

/**
 * In-process wake-up list for campaign work. The database holds the state
 * (campaign status, recipient rows); this only remembers when to run the next
 * chunk or the scheduled launch. Lost on restart, rebuilt by the recovery pass.
 */
@Injectable()
export class WaCampaignQueue {
  private readonly chunkDue = new Map<string, number>();
  private readonly launchDue = new Map<string, number>();

  enqueueChunk(campaignId: string, delayMs = 0): Promise<void> {
    this.chunkDue.set(campaignId, Date.now() + delayMs);
    return Promise.resolve();
  }

  scheduleLaunch(campaignId: string, delayMs: number): Promise<void> {
    this.launchDue.set(campaignId, Date.now() + Math.max(0, delayMs));
    return Promise.resolve();
  }

  cancelLaunch(campaignId: string): Promise<void> {
    this.launchDue.delete(campaignId);
    return Promise.resolve();
  }

  hasChunk(campaignId: string): boolean {
    return this.chunkDue.has(campaignId);
  }

  hasLaunch(campaignId: string): boolean {
    return this.launchDue.has(campaignId);
  }

  takeDueChunks(now: number): string[] {
    return this.take(this.chunkDue, now);
  }

  takeDueLaunches(now: number): string[] {
    return this.take(this.launchDue, now);
  }

  private take(map: Map<string, number>, now: number): string[] {
    const due: string[] = [];
    for (const [id, runAt] of map) {
      if (runAt <= now) {
        map.delete(id);
        due.push(id);
      }
    }
    return due;
  }
}
