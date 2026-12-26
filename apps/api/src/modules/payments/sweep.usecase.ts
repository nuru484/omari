import type { Signal } from "./domain/attempt-machine";

import { opsDb, type Tx, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { applySignal, type Reported } from "./apply-signal.usecase";
import { nextCheckAt } from "./domain/attempt-machine";
import { providerOf } from "./infra/providers";

/** An attempt made this long ago with no answer from the provider is unknown, not new. */
const STALE_AFTER_MS = 60_000;

/**
 * Follows up every attempt that is not final (design 7.11). One made over
 * a minute ago that the provider never answered becomes UNKNOWN. Every
 * pending or unknown attempt whose time has come has the provider asked
 * about it, and what the provider says is applied the same way an event
 * is: succeeded completes the sale, failed or not found fails the
 * attempt and lets the customer try again, pending waits. Each attempt is
 * asked less often the longer it stays open, from 30 seconds out to every
 * two hours. A provider that does not answer changes nothing: the attempt
 * is simply asked again later.
 *
 * No charge is ever sent from here: the sweep only asks (S4).
 */
export async function sweepAttempts(
  now: Date = new Date(),
  only?: { businessId: string },
): Promise<{ asked: number; moved: number; stale: number }> {
  const scope = only ? { businessId: only.businessId } : {};
  const stale = await opsDb.paymentAttempt.findMany({
    select: { businessId: true, id: true },
    take: 500,
    where: {
      ...scope,
      initiatedAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) },
      status: "CREATED",
    },
  });
  for (const { businessId, id } of stale)
    await withTenant(businessId, (tx) =>
      applySignal(tx, id, { kind: "stale" }, "STATUS_QUERY", undefined, now),
    );

  const due = await opsDb.paymentAttempt.findMany({
    orderBy: { nextCheckAt: { nulls: "first", sort: "asc" } },
    select: {
      businessId: true,
      checks: true,
      id: true,
      ownAccount: true,
      provider: true,
      requestReference: true,
    },
    take: 200,
    where: {
      ...scope,
      OR: [{ nextCheckAt: null }, { nextCheckAt: { lte: now } }],
      status: { in: ["PENDING", "UNKNOWN"] },
    },
  });
  let moved = 0;
  for (const attempt of due) {
    const { businessId, id } = attempt;
    // Outside any transaction, like every call to a provider.
    const said = await (
      await providerOf(attempt)
    )
      ?.fetchStatus(attempt.requestReference)
      .catch((error: unknown) => {
        reportError(error, { attemptId: id }, "status query not answered");
        return undefined;
      });
    let signal: Signal | undefined;
    let reported: Reported | undefined;
    if (said?.status === "succeeded") {
      signal = {
        amountMinor: said.amountMinor,
        // A status query has no currency of its own: this provider charges in cedis.
        currency: "GHS",
        kind: "succeeded",
      };
      reported = {
        feeMinor: said.feeMinor,
        providerReference: said.providerReference,
      };
    } else if (said?.status === "failed")
      signal = { code: said.code, kind: "failed" };
    else if (said) signal = { kind: said.status };

    const statusOf = async (tx: Tx) =>
      (
        await tx.paymentAttempt.findFirst({
          select: { status: true },
          where: { id },
        })
      )?.status;
    await withTenant(businessId, async (tx) => {
      const was = await statusOf(tx);
      if (signal)
        await applySignal(tx, id, signal, "STATUS_QUERY", reported, now);
      // Still open: ask again, later than last time.
      await tx.paymentAttempt.updateMany({
        data: {
          checks: { increment: 1 },
          nextCheckAt: nextCheckAt(attempt.checks, now),
        },
        where: { id, status: { in: ["PENDING", "UNKNOWN"] } },
      });
      if ((await statusOf(tx)) !== was) moved++;
    }).catch((error: unknown) => {
      // One that cannot be settled must not hold up everyone else's.
      reportError(error, { attemptId: id }, "payment not settled");
    });
  }
  return { asked: due.length, moved, stale: stale.length };
}
