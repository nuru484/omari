import { z } from "zod";

import { zId } from "./schemas";

/*
 * Messages to many customers at once (design 7.20). A business writes
 * the text, chooses who it is for, and sees how many people and credits
 * it comes to before sending. Only customers who agreed are ever in it,
 * and every message ends with a stop link the business cannot remove.
 */

/** The most a business may write: with a name and the stop link it stays within the parts a message may take. */
export const CAMPAIGN_TEXT_MAX = 480;

/** What a message may carry of each customer and of the business. */
export const CAMPAIGN_FIELDS = [
  { field: "{name}", means: "The customer's name" },
  { field: "{business}", means: "Your business's name" },
] as const;

export const zCampaignText = z
  .string()
  .transform((text) => text.trim())
  .pipe(z.string().min(1, "Write the message").max(CAMPAIGN_TEXT_MAX));

/**
 * Who a message is for, among the customers who agreed to messages: all
 * of them; those who bought at a branch; those who bought, or did not
 * buy, in the last so many days; those who bought a product.
 */
export const zAudience = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ALL") }),
  z.strictObject({ branchId: zId, kind: z.literal("BRANCH") }),
  z.strictObject({
    /** True for those who bought in the days; false for those who did not. */
    bought: z.boolean(),
    days: z.number().int().min(1).max(365),
    kind: z.literal("LAST_PURCHASE"),
  }),
  z.strictObject({ kind: z.literal("PRODUCT"), productId: zId }),
]);
export type Audience = z.infer<typeof zAudience>;

const days = (n: number) => (n === 1 ? "day" : `${String(n)} days`);

/** An audience in words. A branch or product that is gone reads as "a branch", "a product". */
export function audienceWord(
  audience: Audience,
  named: { branch?: null | string; product?: null | string } = {},
): string {
  if (audience.kind === "ALL") return "Everyone who agreed to messages";
  if (audience.kind === "BRANCH")
    return `Those who bought at ${named.branch ?? "a branch"}`;
  if (audience.kind === "PRODUCT")
    return `Those who bought ${named.product ?? "a product"}`;
  return audience.bought
    ? `Those who bought in the last ${days(audience.days)}`
    : `Those who have not bought in the last ${days(audience.days)}`;
}

export const zCampaignPreview = z.strictObject({
  audience: zAudience,
  text: zCampaignText,
});

/** Starting a message. `id` is made by the phone or browser, so pressing twice sends once. */
export const zCampaignStart = z.strictObject({
  audience: zAudience,
  id: zId,
  /** When to start; null for now. Sending only ever happens in the day. */
  sendAt: z.iso.datetime().nullable(),
  text: zCampaignText,
});
export type CampaignStart = z.infer<typeof zCampaignStart>;

/** A customer named only by a number, as one a payment made, is greeted as a customer. */
const greeted = (name: string): string =>
  /^[\d\s+]+$/.test(name) ? "Customer" : name;

/** The text one customer gets: the fields filled in, and the stop link at its end. */
export const campaignMessage = (
  text: string,
  who: { business: string; name: string },
  stopUrl: string,
): string =>
  `${text
    .replaceAll("{name}", greeted(who.name))
    .replaceAll("{business}", who.business)} Stop: ${stopUrl}`;

/*
 * Messages to customers go out in the day only: from 8 in the morning to
 * 8 at night, Ghana time, which is UTC all year.
 */
export const SMS_DAY_FROM = 8;
export const SMS_DAY_TO = 20;

export const isSmsDaytime = (at: Date): boolean =>
  at.getUTCHours() >= SMS_DAY_FROM && at.getUTCHours() < SMS_DAY_TO;

/** `at` itself in the day; otherwise the next 8 in the morning. */
export function nextSmsDaytime(at: Date): Date {
  if (isSmsDaytime(at)) return at;
  const next = new Date(at);
  if (at.getUTCHours() >= SMS_DAY_TO) next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(SMS_DAY_FROM, 0, 0, 0);
  return next;
}

/** What sending would come to, before anything is sent. */
export interface CampaignPreview {
  /** Credits the business can use now. */
  available: string;
  /** Credits it takes: a part of a message each. */
  credits: string;
  /** The message as its first recipient would get it. */
  example: null | string;
  /** More people than a business may message at once, or in a day. */
  overLimit: boolean;
  /** The most parts any one message takes. */
  parts: number;
  /** Why a person at Omari has stopped this business's messages, when one has. */
  paused: null | string;
  recipients: number;
  /** The name the messages come from. */
  sender: string;
  /** Credits it is short by; "0" when there are enough. */
  short: string;
  /** When sending would begin if started now: now, or 8 in the morning. */
  startsAt: string;
}

export const CAMPAIGN_STATUSES = [
  "SCHEDULED",
  "SENDING",
  "PAUSED",
  "DONE",
  "CANCELLED",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/** A message in a list. */
export interface CampaignRow {
  createdAt: string;
  finishedAt: null | string;
  id: string;
  /** Stopped by a person at Omari, whatever its own state. */
  heldByOmari: boolean;
  pausedFor: "NO_CREDITS" | "OWNER" | null;
  recipients: number;
  sendAt: string;
  /** Handed over to be sent so far. */
  sent: number;
  status: CampaignStatus;
  text: string;
}

/** A message, whole, with what became of it. */
export interface CampaignView extends CampaignRow {
  audience: string;
  /** Who started it, as the business knows them. */
  by: null | string;
  credits: { held: string; used: string };
  /** The message as one recipient got it. */
  example: null | string;
  results: {
    delivered: number;
    failed: number;
    /** Recipients who have stopped messages since it was started. */
    optOuts: number;
    skipped: { cancelled: number; consent: number; gone: number };
    waiting: number;
  };
  sender: string;
}

/** Where a message stands, in words. */
export function campaignWord(
  row: Pick<CampaignRow, "heldByOmari" | "pausedFor" | "sendAt" | "status">,
  now: Date = new Date(),
): string {
  if (row.status === "DONE") return "Sent";
  if (row.status === "CANCELLED") return "Cancelled";
  if (row.heldByOmari) return "Stopped by Omari";
  if (row.status === "PAUSED")
    return row.pausedFor === "NO_CREDITS"
      ? "Paused: out of SMS credits"
      : "Paused";
  if (new Date(row.sendAt) > now) return "Scheduled";
  return isSmsDaytime(now) ? "Sending" : "Waiting for 8 in the morning";
}

/** A person at Omari stops or frees a business's messages, saying why. */
export const zMessagesPause = z.strictObject({
  paused: z.boolean(),
  reason: z.string().trim().min(5).max(500),
});

/** A complaint about a business's messages, as a person at Omari heard it. */
export const zSmsComplaint = z.strictObject({
  note: z.string().trim().min(5).max(500),
});
