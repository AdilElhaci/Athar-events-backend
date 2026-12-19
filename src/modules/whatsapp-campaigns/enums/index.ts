export enum WaCampaignStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  SENDING = 'sending',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  FAILED = 'failed',
}

/** Our side of a send: was it handed to Meta? */
export enum WaCampaignRecipientStatus {
  PENDING = 'pending',
  SENDING = 'sending',
  SENT = 'sent',
  FAILED = 'failed',
  /** The number opted out of marketing from this sender. */
  SKIPPED_OPTED_OUT = 'skipped_opted_out',
  /** May have reached Meta (timeout, 5xx); never resent. */
  UNKNOWN = 'unknown',
}

/**
 * Meta's side, from the status webhook. Declared in rank order so
 * `delivery_status < :next` is the monotonic rule; FAILED is last.
 */
export enum WaCampaignDeliveryStatus {
  NONE = 'none',
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  FAILED = 'failed',
}

/** An inbox send by a person (or a test send): one attempt, never retried. */
export enum WaCampaignReplyState {
  SENDING = 'sending',
  SENT = 'sent',
  FAILED = 'failed',
  UNKNOWN = 'unknown',
}

export enum WaCampaignInboundType {
  TEXT = 'text',
  BUTTON = 'button',
  OTHER = 'other',
}

export enum WaCampaignMediaState {
  PENDING = 'pending',
  STORED = 'stored',
  FAILED = 'failed',
  TOO_LARGE = 'too_large',
}

export enum WaCampaignOptOutReason {
  /** Free text such as "STOP" or "إيقاف". */
  KEYWORD = 'keyword',
  /** A tap on a template's stop button. */
  BUTTON = 'button',
  /** Meta error 131050: the user stopped marketing messages from this business. */
  META_STOPPED = 'meta_stopped',
  MANUAL = 'manual',
}
