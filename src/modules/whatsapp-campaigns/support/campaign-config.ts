/** Sender pacing and import limits for WhatsApp campaigns (fixed values; change here if needed). */
export const WA_CAMPAIGN = {
  /** Recipients per chunk. */
  chunkSize: 50,
  /** Messages per second across one campaign. */
  ratePerSecond: 10,
  /** Import limit: rows in one Excel file. */
  maxRows: 50_000,
  /** A chunk claimed longer ago than this is treated as lost. */
  staleSendingMinutes: 15,
} as const;
