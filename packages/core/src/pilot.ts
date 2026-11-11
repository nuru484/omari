/*
 * What the console shows while the pilot runs (UI-SPEC 4.10, items 261 and
 * 262): the measures of design 1.7 week by week, and the phones holding
 * sales they have not sent.
 */

/** A phone that has held something unsent for more than a day. */
export interface StalePhoneRow {
  /** The app version it last reported, if it has said. */
  appVersion: null | string;
  branch: string;
  businessId: string;
  businessName: string;
  /** The phone's short code, as on its sale numbers. */
  code: string;
  deviceId: string;
  lastSeenAt: null | string;
  name: null | string;
  /** When the oldest thing it still holds was made. */
  oldestQueuedAt: string;
  /** How many things it said it held, when it last said. */
  queued: null | number;
}

/**
 * One week of the pilot, Monday to Sunday, counted from Omari's own
 * records. Each pair is what the target is a share of, and how much of it
 * met the target; the page works out the share.
 */
export interface PilotWeek {
  /** Mobile money payments customers approved, and those final within five minutes. */
  payments: { approved: number; withinFiveMinutes: number };
  /** Text messages a provider accepted, and those it reported delivered. */
  sms: { accepted: number; delivered: number };
  /** Lines counted at stocktakes, and those that matched the book exactly. */
  stock: { counted: number; matched: number };
  /** Provider payments Omari had no record of, and payments taken twice. */
  unmatched: { duplicates: number; orphans: number };
  /** Businesses that sold on five or more days of the week. */
  usage: { sellingFiveDays: number };
  /** The Monday the week starts on, YYYY-MM-DD. */
  weekStart: string;
}

export interface PilotMeasuresView {
  /** Businesses approved now: what merchant usage is a share of. */
  approvedBusinesses: number;
  /** The last eight weeks, this week first. */
  weeks: PilotWeek[];
}
