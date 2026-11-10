import type { PayState } from "@omari/core";

export type AttemptStatus =
  "CREATED" | "PENDING" | "SUCCEEDED" | "FAILED" | "UNKNOWN" | "REVERSED";

export const LIVE_ATTEMPT: readonly AttemptStatus[] = [
  "CREATED",
  "PENDING",
  "UNKNOWN",
];

/**
 * Where a sale's payment stands, for the payment page and the cashier's
 * phone alike. Paid comes only from a completed sale. While money may be
 * moving, or has arrived and the sale could not be completed, the answer is
 * WAITING: nobody is offered a second charge, and nobody is told Paid.
 */
export function payState(
  sale: {
    expiresAt: Date | null;
    status: "AWAITING_PAYMENT" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  },
  lastAttempt: AttemptStatus | null,
  now: Date,
): PayState {
  if (sale.status === "COMPLETED") return "PAID";
  if (
    lastAttempt !== null &&
    (LIVE_ATTEMPT.includes(lastAttempt) || lastAttempt === "SUCCEEDED")
  )
    return "WAITING";
  if (
    sale.status !== "AWAITING_PAYMENT" ||
    (sale.expiresAt !== null && sale.expiresAt <= now)
  )
    return "EXPIRED";
  return lastAttempt === "FAILED" ? "FAILED" : "PAYABLE";
}
