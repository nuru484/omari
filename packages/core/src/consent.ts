import { z } from "zod";

import { zId } from "./schemas";

/*
 * Consent to marketing messages (design 7.18, A1). A customer is opted in
 * only by an explicit act of their own, or by staff recording that they
 * agreed, with the wording they agreed to. Withdrawing takes effect at
 * once and belongs to one business. Receipts and reminders of what is owed
 * are service messages and need none of this.
 */

export const CONSENT_STATES = ["NONE", "GRANTED", "WITHDRAWN"] as const;
export type ConsentState = (typeof CONSENT_STATES)[number];

export const CONSENT_SOURCES = [
  "PAYMENT_PAGE",
  "USSD",
  "STAFF",
  "IMPORT",
  "STOP_LINK",
] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

/**
 * The words a customer agrees to, by version. A change of words is a new
 * version: an event keeps the number of the words that were shown.
 * LEGAL-VERIFY before launch.
 */
export const CONSENT_WORDING = {
  text: (business: string): string =>
    `I agree to get offers and news from ${business} by SMS. I can stop them at any time.`,
  version: 1,
} as const;

/**
 * Where a customer stands after an act of consent (design 7.18). A
 * withdrawal always stands. Agreeing opts them in, except through a sheet
 * brought in after they withdrew: an import never overrides someone who
 * said stop.
 */
export function nextConsent(
  current: ConsentState,
  act: { granted: boolean; source: ConsentSource },
): ConsentState {
  if (!act.granted) return "WITHDRAWN";
  if (act.source === "IMPORT" && current === "WITHDRAWN") return "WITHDRAWN";
  return "GRANTED";
}

/** Whether marketing may be sent to someone who stands so (INV-10). */
export const mayMarket = (state: ConsentState): boolean => state === "GRANTED";

const SOURCE_WORDS: Record<ConsentSource, string> = {
  IMPORT: "on a customer sheet the owner vouched for",
  PAYMENT_PAGE: "on the payment page",
  STAFF: "recorded by staff",
  STOP_LINK: "by their stop link",
  USSD: "on the USSD menu",
};

/** A customer's consent, as their record shows it. */
export interface ConsentView {
  /** When they last agreed or withdrew. */
  at: null | string;
  /** The member of staff who recorded the latest act, where one did. */
  by: null | string;
  source: ConsentSource | null;
  state: ConsentState;
}

/** "Agreed to messages on the payment page", "Asked to stop messages", and so on. */
export function consentWord(
  consent: Pick<ConsentView, "source" | "state">,
): string {
  const how = consent.source ? `, ${SOURCE_WORDS[consent.source]}` : "";
  return consent.state === "GRANTED"
    ? `Agreed to messages${how}`
    : consent.state === "WITHDRAWN"
      ? `Asked to stop messages${how}`
      : "Has not agreed to messages";
}

/**
 * Staff recording what a customer said: that they agreed, to the wording
 * of the version named, or that they asked to stop. `id` is made once a
 * form, so recording it twice is one event.
 */
export const zConsentRecord = z
  .strictObject({
    agreed: z.boolean(),
    id: zId,
    wordingVersion: z.number().int().positive().nullable(),
  })
  .refine((record) => !record.agreed || record.wordingVersion !== null, {
    message: "Agreeing names the wording agreed to",
    path: ["wordingVersion"],
  });
export type ConsentRecord = z.infer<typeof zConsentRecord>;

/** What a stop link opens: whose messages, and where the customer stands. */
export interface StopView {
  business: string;
  /** They stopped through this link a moment ago and may still undo it. */
  canUndo: boolean;
  state: ConsentState;
}

export const zStopAction = z.strictObject({
  action: z.enum(["STOP", "UNDO"]),
});

/** How long after stopping through the link the same link may undo it. */
export const STOP_UNDO_MINUTES = 10;
