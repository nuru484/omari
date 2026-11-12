/*
 * What the console shows while the pilot runs (UI-SPEC 4.10, items 261 and
 * 262): the measures of design 1.7 week by week, and the phones holding
 * sales they have not sent.
 */

import type { BusinessStatus } from "./onboarding";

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

/** One day across every business, from the rollups each business's own reports read. */
export interface PlatformDay {
  /** Businesses that sold that day. */
  businesses: number;
  credit: string;
  day: string;
  /** The shops' own word: cash, or money sent outside Omari. */
  reported: string;
  sales: number;
  total: string;
  /** Confirmed by the mobile money provider. */
  verified: string;
}

/**
 * The console's report on the whole of Omari for a period of days: who is
 * on it, what they sold, the mobile money that went through and the
 * messages sent. Amounts are pesewas as strings.
 */
export interface PlatformReport {
  businesses: {
    /** Every business by where it stands now, whatever the period. */
    byStatus: { count: number; status: BusinessStatus }[];
    /** Applications an operator decided in the period. */
    decided: number;
    /** Sold at least once in the period. */
    selling: number;
    /** Applications sent in the period. */
    submitted: number;
  };
  /** The days something was sold, oldest first. */
  days: PlatformDay[];
  /** Text messages a provider took in the period, and what became of them. */
  messages: { delivered: number; failed: number; sent: number };
  /** Customers' mobile money started in the period; payments made to Omari are not here. */
  payments: {
    /** What went through. */
    amount: string;
    attempts: number;
    byNetwork: { failed: number; network: string; succeeded: number }[];
    failed: number;
    /** Omari's fee on what went through. */
    fees: string;
    succeeded: number;
    /** Not settled either way yet. */
    waiting: number;
  };
  /** The ten businesses that sold most in the period. */
  top: { businessId: string; name: string; sales: number; total: string }[];
  totals: Omit<PlatformDay, "businesses" | "day"> & { returned: string };
}
