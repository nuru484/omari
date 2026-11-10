import type { AttemptStatus } from "./pay-state";

/*
 * What anything a provider says does to an attempt (design 4.6, 7.11).
 * Pure: the same table decides for an event, a status query and the
 * sweep, in any order and however often a thing is said, so one payment
 * completes its sale once and nothing said late or twice undoes it (INV-5).
 */

/** Something learned about an attempt, from the provider or from the clock. */
export type Signal =
  /** The provider's status query found nothing under the reference. */
  | { kind: "not_found" }
  /** The provider's status query says it is waiting for the customer. */
  | { kind: "pending" }
  /** Made over a minute ago and never answered: money may or may not move. */
  | { kind: "stale" }
  | {
      amountMinor: bigint;
      currency: string;
      kind: "succeeded";
    }
  | { code: string; kind: "failed" };

export interface Decision {
  /**
   * AMOUNT_MISMATCH: the provider confirmed another amount or currency than
   * was asked. The attempt still records that money moved; the sale is
   * never completed on it (INV-12).
   */
  exception: "AMOUNT_MISMATCH" | null;
  /** Why it failed, when it moves to FAILED. */
  failureCode: null | string;
  /** Whether to try to complete the sale now. The sale decides if it can (INV-13). */
  settle: boolean;
  /** The status to move to, or null to leave the attempt as it is. */
  to: AttemptStatus | null;
}

const NOTHING: Decision = {
  exception: null,
  failureCode: null,
  settle: false,
  to: null,
};

/**
 * Decides what a signal does to an attempt.
 *
 * - Success is final: nothing moves a succeeded attempt but a reversal,
 *   and a success said twice changes nothing.
 * - A success may follow a failure: a provider that said failed, or not
 *   found, can still report that the money moved after all.
 * - A failure never undoes a success, and is not said twice.
 * - Only a live attempt (made, pending or unknown) can fail or go stale.
 */
export function decide(
  attempt: { amount: bigint; status: AttemptStatus },
  signal: Signal,
): Decision {
  const { status } = attempt;
  const live =
    status === "CREATED" || status === "PENDING" || status === "UNKNOWN";
  switch (signal.kind) {
    case "succeeded": {
      if (!live && status !== "FAILED") return NOTHING;
      const matches =
        signal.currency === "GHS" && signal.amountMinor === attempt.amount;
      return {
        exception: matches ? null : "AMOUNT_MISMATCH",
        failureCode: null,
        settle: matches,
        to: "SUCCEEDED",
      };
    }
    case "failed":
      return live
        ? { ...NOTHING, failureCode: signal.code, to: "FAILED" }
        : NOTHING;
    case "not_found":
      return live
        ? { ...NOTHING, failureCode: "NOT_FOUND", to: "FAILED" }
        : NOTHING;
    case "pending":
      return status === "CREATED" || status === "UNKNOWN"
        ? { ...NOTHING, to: "PENDING" }
        : NOTHING;
    case "stale":
      return status === "CREATED" ? { ...NOTHING, to: "UNKNOWN" } : NOTHING;
  }
}

/** How long to wait before asking the provider again, by how often it was asked (design 7.11). */
const BACKOFF_SECONDS = [30, 60, 120, 300, 600, 1800, 3600, 7200];

/** When to ask the provider about an attempt next: from 30 seconds out to every two hours. */
export const nextCheckAt = (checks: number, now: Date): Date =>
  new Date(
    now.getTime() +
      (BACKOFF_SECONDS[Math.min(checks, BACKOFF_SECONDS.length - 1)] ?? 7200) *
        1000,
  );
