import { z } from "zod";

/*
 * Messages a business sends its customers (design 7.20): the name they
 * come from, and later what is sent and to whom.
 */

/**
 * A sender name as the networks allow it: 3 to 11 letters, digits or
 * spaces, and not only digits, which would read as a phone number.
 */
export const zSenderName = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .regex(/^[A-Za-z0-9 ]{3,11}$/, "3 to 11 letters, digits or spaces")
      .refine((name) => !/^[0-9 ]+$/.test(name), "Not only digits"),
  );

export const zSenderIdRequest = z.strictObject({ name: zSenderName });

export const SENDER_ID_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "RETIRED",
] as const;
export type SenderIdStatus = (typeof SENDER_ID_STATUSES)[number];

/** The name a business's messages come from, and what it has asked for. */
export interface SenderIdView {
  /** The business's own approved name; null while it uses the shared one. */
  inUse: null | string;
  /** The latest name it asked for that is not the one in use: waiting, or refused. */
  request: null | {
    at: string;
    name: string;
    /** Why it was refused. */
    reason: null | string;
    status: "REJECTED" | "REQUESTED";
  };
  /** Omari's shared name, which messages carry until the business has its own. */
  shared: string;
}

/** A sender name waiting for a person at Omari. */
export interface SenderIdQueueRow {
  businessId: string;
  businessName: string;
  id: string;
  /** The name the business uses now, if it has its own. */
  inUse: null | string;
  name: string;
  requestedAt: string;
}

/** Approve, once the name is registered with the providers; or refuse, saying why. */
export const zSenderIdDecision = z
  .strictObject({
    approve: z.boolean(),
    reason: z.string().trim().max(300).nullable().default(null),
  })
  .refine(
    (decision) => decision.approve || (decision.reason ?? "").length >= 3,
    {
      message: "Say why it is refused",
      path: ["reason"],
    },
  );
export type SenderIdDecision = z.infer<typeof zSenderIdDecision>;
