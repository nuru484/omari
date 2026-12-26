import {
  type ReconciliationCounts,
  type ReconciliationFinding,
  newId,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";
import type {
  CollectionProvider,
  ProviderSettlement,
  ProviderTransaction,
} from "./domain/provider";

import { opsDb, withTenant } from "../../platform/db";
import { alert, reportError } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { applySignal, raiseException } from "./apply-signal.usecase";
import { collectionProvider } from "./infra/providers";
import { PLATFORM_PAYEE } from "./platform-charge";
import { appendEvent } from "../../platform/outbox";

/*
 * Reconciliation (design 7.15): Omari's payments against the provider's
 * own records, three ways. What the provider says of each payment, what
 * Omari holds, and what the provider has paid out. Being paid and being
 * paid out are two facts, kept apart.
 *
 * A run never edits a confirmed record. It moves a payment on by the same
 * use case an event does, marks a payment paid out, or leaves an exception
 * for a person. Run twice over the same records, it does nothing the
 * second time: every run reads a window of days again, so a run that
 * failed or never ran is covered by the next.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Payments still waiting on the provider or the customer. */
const OPEN = ["CREATED", "PENDING", "UNKNOWN"] as const;
/** ponytail: so many late or stuck payments a run; the next run takes the next. */
const PER_RUN = 500;

export interface ReconcileOptions {
  /** The operator who asked, for a run on demand. */
  by?: string;
  now?: Date;
  /** One business only: for tests, which share a database. */
  only?: { businessId: string };
  trigger: "ON_DEMAND" | "SCHEDULED";
}

export interface ReconcileResult {
  counts: ReconciliationCounts;
  runId: string;
  status: "COMPLETED" | "FAILED";
}

interface Found {
  attemptId?: string;
  detail?: Prisma.InputJsonObject;
  finding: ReconciliationFinding;
  reference: string;
  shop?: string;
}

/** What a payment pays out: the amount less both fees (D16). */
const netOf = (attempt: {
  amount: bigint;
  netAmount: bigint | null;
  platformFee: bigint;
  providerFee: bigint | null;
}): bigint =>
  attempt.netAmount ??
  attempt.amount - attempt.platformFee - (attempt.providerFee ?? 0n);

/**
 * The business a provider's payee belongs to. A payee is one wallet's
 * (design 7.12); a code two accounts claim is nobody's until a person has
 * looked, and money is never placed by a guess.
 */
async function holderOf(payeeCode: string) {
  const holders = await opsDb.settlementAccount.findMany({
    select: { businessId: true, id: true },
    take: 2,
    where: { providerPayeeCode: payeeCode },
  });
  if (holders.length > 1) alert("payee code held twice", { payeeCode });
  return holders.length === 1 ? holders[0] : undefined;
}

/** Every payee a payout may be for: Omari itself, and each wallet that may still be owed. */
async function payeesOf(provider: string): Promise<string[]> {
  const accounts = await opsDb.settlementAccount.findMany({
    distinct: ["providerPayeeCode"],
    select: { providerPayeeCode: true },
    where: {
      provider,
      providerPayeeCode: { not: null },
      status: { in: ["ACTIVE", "RETIRING"] },
    },
  });
  return [
    PLATFORM_PAYEE,
    ...accounts.flatMap(({ providerPayeeCode }) => providerPayeeCode ?? []),
  ];
}

class Run {
  readonly counts: ReconciliationCounts = {
    applied: 0,
    exceptions: 0,
    mismatched: 0,
    orphans: 0,
    settled: 0,
    settlements: 0,
    transactions: 0,
  };
  readonly found: Found[] = [];

  constructor(
    private readonly provider: CollectionProvider,
    private readonly now: Date,
    private readonly only: { businessId: string } | undefined,
  ) {}

  private inScope(businessId: string | undefined): boolean {
    return !this.only || this.only.businessId === businessId;
  }

  /** One payment as the provider holds it, against the attempt of ours it names. */
  async transaction(txn: ProviderTransaction): Promise<void> {
    const attempt = await opsDb.paymentAttempt.findUnique({
      select: {
        amount: true,
        businessId: true,
        id: true,
        platformFee: true,
        providerFee: true,
        status: true,
        tender: { select: { saleId: true } },
      },
      where: { requestReference: txn.reference },
    });
    if (!attempt) {
      // Money the provider took that Omari never asked for.
      if (txn.status !== "succeeded") return;
      const holder = await holderOf(txn.payeeCode);
      if (!this.inScope(holder?.businessId)) return;
      const detail = {
        amount: txn.amountMinor.toString(),
        payee: txn.payeeCode,
        providerReference: txn.providerReference,
        reference: txn.reference,
      };
      if (holder) {
        const raised = await withTenant(holder.businessId, (tx) =>
          raiseException(tx, {
            attemptId: null,
            businessId: holder.businessId,
            detail,
            kind: "ORPHAN_PROVIDER_TXN",
            saleId: null,
          }),
        );
        // Seen by an earlier run and still with a person: not found anew.
        if (!raised) return;
        this.counts.exceptions++;
      } else alert("provider payment for a payee nobody holds", detail);
      this.counts.orphans++;
      this.found.push({
        detail,
        finding: "ORPHAN_PROVIDER_TXN",
        reference: txn.reference,
        ...(holder ? { shop: holder.businessId } : {}),
      });
      return;
    }
    const { businessId, id } = attempt;
    if (!this.inScope(businessId) || txn.status === "pending") return;
    const about = { attemptId: id, reference: txn.reference, shop: businessId };

    if (txn.status === "failed") {
      if (!OPEN.some((status) => status === attempt.status)) return;
      await withTenant(businessId, (tx) =>
        applySignal(
          tx,
          id,
          { code: "PROVIDER_FAILED", kind: "failed" },
          "RECONCILIATION",
          undefined,
          this.now,
        ),
      );
      this.counts.applied++;
      this.found.push({ ...about, finding: "APPLIED_FAILURE" });
      return;
    }

    if (attempt.status !== "SUCCEEDED") {
      // The provider has the money and Omari does not know it yet: the
      // same use case an event runs, so the same rules hold.
      if (attempt.status === "REVERSED") return;
      const exception = await withTenant(businessId, (tx) =>
        applySignal(
          tx,
          id,
          { amountMinor: txn.amountMinor, currency: "GHS", kind: "succeeded" },
          "RECONCILIATION",
          {
            feeMinor: txn.feeMinor,
            providerReference: txn.providerReference,
          },
          this.now,
        ),
      );
      this.counts.applied++;
      if (exception) this.counts.exceptions++;
      this.found.push({
        ...about,
        detail: { exception, was: attempt.status },
        finding: "APPLIED_SUCCESS",
      });
      return;
    }

    // Both say paid. The provider's fee is taken from its record where the
    // event did not carry it: a payout cannot be judged without it.
    if (attempt.providerFee === null && txn.feeMinor !== null) {
      const fee = txn.feeMinor;
      await withTenant(businessId, (tx) =>
        tx.paymentAttempt.updateMany({
          data: {
            netAmount: attempt.amount - fee - attempt.platformFee,
            providerFee: fee,
          },
          where: { businessId, id, providerFee: null },
        }),
      );
    }
    if (txn.amountMinor === attempt.amount) return;
    const detail = {
      asked: attempt.amount.toString(),
      confirmed: txn.amountMinor.toString(),
      currency: "GHS",
    };
    const raised = await withTenant(businessId, (tx) =>
      raiseException(tx, {
        attemptId: id,
        businessId,
        detail,
        kind: "AMOUNT_MISMATCH",
        saleId: attempt.tender?.saleId ?? null,
      }),
    );
    if (!raised) return;
    this.counts.exceptions++;
    this.found.push({ ...about, detail, finding: "AMOUNT_MISMATCH" });
  }

  /** Payments nobody has answered for too long: a person looks. */
  async unresolved(): Promise<void> {
    const hours = await setting("recon.unresolved_hours");
    const stuck = await opsDb.paymentAttempt.findMany({
      orderBy: { initiatedAt: "asc" },
      select: {
        amount: true,
        businessId: true,
        id: true,
        initiatedAt: true,
        requestReference: true,
        status: true,
        tender: { select: { saleId: true } },
      },
      take: PER_RUN,
      where: {
        exceptions: { none: { kind: "UNRESOLVED_PENDING" } },
        initiatedAt: { lt: new Date(this.now.getTime() - hours * HOUR_MS) },
        // Those of shops' own accounts too: nobody else would say it.
        OR: [{ ownAccount: true }, { provider: this.provider.key }],
        status: { in: [...OPEN] },
        ...(this.only ? { businessId: this.only.businessId } : {}),
      },
    });
    for (const attempt of stuck) {
      const detail = {
        amount: attempt.amount.toString(),
        since: attempt.initiatedAt.toISOString(),
        status: attempt.status,
      };
      const raised = await withTenant(attempt.businessId, (tx) =>
        raiseException(tx, {
          attemptId: attempt.id,
          businessId: attempt.businessId,
          detail,
          kind: "UNRESOLVED_PENDING",
          saleId: attempt.tender?.saleId ?? null,
        }),
      );
      if (!raised) continue;
      this.counts.exceptions++;
      this.found.push({
        attemptId: attempt.id,
        detail,
        finding: "UNRESOLVED_PENDING",
        reference: attempt.requestReference,
        shop: attempt.businessId,
      });
    }
  }

  /**
   * A payout to Omari's own account (build plan 8.3): Omari's fee on each
   * merchant's payment it names, and the net of each payment made to Omari
   * itself. It is kept once, and one that differs is said, never adjusted.
   */
  private async toOmari(payout: ProviderSettlement): Promise<void> {
    const provider = this.provider.key;
    const known = await opsDb.platformPayout.count({
      where: { provider, providerBatchId: payout.id },
    });
    if (known > 0) return;
    const attempts = await opsDb.paymentAttempt.findMany({
      select: {
        amount: true,
        businessId: true,
        netAmount: true,
        platformChargeId: true,
        platformFee: true,
        status: true,
      },
      where: { requestReference: { in: payout.references } },
    });
    // A run for one business reads only a payout wholly about it.
    if (
      this.only &&
      (attempts.length === 0 ||
        attempts.some((one) => !this.inScope(one.businessId)))
    )
      return;
    const expected = attempts
      .filter((one) => one.status === "SUCCEEDED")
      .reduce(
        (sum, one) =>
          sum +
          (one.platformChargeId
            ? (one.netAmount ?? one.amount)
            : one.platformFee),
        0n,
      );
    await opsDb.platformPayout.create({
      data: {
        amount: payout.amountMinor,
        expected,
        id: newId(),
        paidAt: payout.at,
        payments: attempts.length,
        provider,
        providerBatchId: payout.id,
      },
    });
    const unknown = payout.references.length - attempts.length;
    const detail = {
      amount: payout.amountMinor.toString(),
      expected: expected.toString(),
      unknown,
    };
    const finding =
      payout.amountMinor === expected && unknown === 0
        ? "OMARI_PAYOUT_MATCHED"
        : payout.amountMinor < expected
          ? "OMARI_PAYOUT_SHORT"
          : "OMARI_PAYOUT_OVER";
    if (finding !== "OMARI_PAYOUT_MATCHED")
      alert("payout to Omari differs from what it names", {
        ...detail,
        payout: payout.id,
      });
    this.found.push({ detail, finding, reference: payout.id });
  }

  /**
   * One payout: the payments it names are marked paid out, oldest first,
   * for as far as the money goes. What it does not cover is a mismatch
   * (S14). A payout is imported once.
   */
  async payout(payout: ProviderSettlement): Promise<void> {
    if (payout.payeeCode === PLATFORM_PAYEE) return this.toOmari(payout);
    const provider = this.provider.key;
    const known = await opsDb.settlementBatch.count({
      where: { provider, providerBatchId: payout.id },
    });
    if (known > 0) return;
    const holder = await holderOf(payout.payeeCode);
    if (!this.inScope(holder?.businessId)) return;
    if (!holder) {
      this.counts.orphans++;
      const detail = {
        amount: payout.amountMinor.toString(),
        payee: payout.payeeCode,
      };
      alert("provider payout to a payee nobody holds", detail);
      this.found.push({
        detail,
        finding: "PAYOUT_UNKNOWN",
        reference: payout.id,
      });
      return;
    }
    const { businessId } = holder;

    const result = await withTenant(businessId, async (tx) => {
      const attempts = await tx.paymentAttempt.findMany({
        orderBy: [{ confirmedAt: "asc" }, { id: "asc" }],
        select: {
          amount: true,
          id: true,
          netAmount: true,
          platformFee: true,
          providerFee: true,
          requestReference: true,
          tender: { select: { saleId: true } },
        },
        where: {
          businessId,
          requestReference: { in: payout.references },
          // Paid out once: a payment an earlier payout covered is not due.
          settlementStatus: { not: "SETTLED" },
          status: "SUCCEEDED",
        },
      });
      const ours = new Set(attempts.map((one) => one.requestReference));
      const strangers = payout.references.filter((one) => !ours.has(one));
      let left = payout.amountMinor;
      const covered: typeof attempts = [];
      const short: typeof attempts = [];
      for (const attempt of attempts) {
        const net = netOf(attempt);
        if (net <= left) {
          left -= net;
          covered.push(attempt);
        } else short.push(attempt);
      }
      const expected = attempts.reduce((sum, one) => sum + netOf(one), 0n);
      const batchId = newId();
      await tx.settlementBatch.create({
        data: {
          amount: payout.amountMinor,
          businessId,
          expected,
          id: batchId,
          paidAt: payout.at,
          provider,
          providerBatchId: payout.id,
          settlementAccountId: holder.id,
        },
      });
      await appendEvent(tx, {
        aggregateId: batchId,
        aggregateType: "settlement_batch",
        payload: { businessId },
        type: "payout.received",
      });
      await tx.settlementItem.createMany({
        data: covered.map((attempt) => ({
          amount: netOf(attempt),
          attemptId: attempt.id,
          batchId,
          businessId,
          id: newId(),
        })),
      });
      const coveredIds = covered.map((one) => one.id);
      await tx.paymentAttempt.updateMany({
        data: { settledAt: payout.at, settlementStatus: "SETTLED" },
        where: { businessId, id: { in: coveredIds } },
      });
      // A payout that was late or short, and has now come, closes its own.
      await tx.paymentException.updateMany({
        data: {
          resolution: "PAID_OUT_LATER",
          resolvedAt: this.now,
          status: "RESOLVED",
        },
        where: {
          attemptId: { in: coveredIds },
          businessId,
          kind: "SETTLEMENT_MISMATCH",
          status: "OPEN",
        },
      });
      let raised = 0;
      for (const attempt of short) {
        await tx.paymentAttempt.updateMany({
          data: { settlementStatus: "MISMATCH" },
          where: { businessId, id: attempt.id },
        });
        const fresh = await raiseException(tx, {
          attemptId: attempt.id,
          businessId,
          detail: {
            batch: payout.id,
            due: netOf(attempt).toString(),
            expected: expected.toString(),
            paid: payout.amountMinor.toString(),
          },
          kind: "SETTLEMENT_MISMATCH",
          saleId: attempt.tender?.saleId ?? null,
        });
        if (fresh) raised++;
      }
      // More than the payments it names come to, or payments Omari cannot
      // place: money is in the merchant's wallet that nothing accounts for.
      const over = short.length === 0 && (left > 0n || strangers.length > 0);
      if (
        over &&
        (await raiseException(tx, {
          attemptId: null,
          businessId,
          detail: {
            expected: expected.toString(),
            paid: payout.amountMinor.toString(),
            reference: payout.id,
            unknown: strangers,
          },
          kind: "SETTLEMENT_MISMATCH",
          saleId: null,
        }))
      )
        raised++;
      return { covered, expected, over, raised, short };
    });

    this.counts.settled += result.covered.length;
    this.counts.mismatched += result.short.length;
    this.counts.exceptions += result.raised;
    const amounts = {
      expected: result.expected.toString(),
      paid: payout.amountMinor.toString(),
    };
    this.found.push({
      detail: { ...amounts, payments: result.covered.length },
      finding: result.over
        ? "PAYOUT_OVER"
        : result.short.length > 0
          ? "PAYOUT_SHORT"
          : "PAYOUT_MATCHED",
      reference: payout.id,
      shop: businessId,
    });
    for (const attempt of result.short)
      this.found.push({
        attemptId: attempt.id,
        detail: { batch: payout.id, due: netOf(attempt).toString() },
        finding: "SETTLEMENT_MISMATCH",
        reference: attempt.requestReference,
        shop: businessId,
      });
  }

  /** Payments confirmed long enough ago that their payout should have come, and has not. */
  async unpaid(): Promise<void> {
    const days = await setting("recon.settlement_due_days");
    const late = await opsDb.paymentAttempt.findMany({
      orderBy: { confirmedAt: "asc" },
      select: {
        amount: true,
        businessId: true,
        confirmedAt: true,
        id: true,
        netAmount: true,
        platformFee: true,
        providerFee: true,
        requestReference: true,
        tender: { select: { saleId: true } },
      },
      take: PER_RUN,
      where: {
        confirmedAt: { lt: new Date(this.now.getTime() - days * DAY_MS) },
        // Paid out by the shop's own provider: not Omari's to follow.
        ownAccount: false,
        provider: this.provider.key,
        // A payment to Omari itself is never paid out to the business.
        purpose: { not: "PLATFORM" },
        settlementStatus: "UNSETTLED",
        status: "SUCCEEDED",
        ...(this.only ? { businessId: this.only.businessId } : {}),
      },
    });
    for (const attempt of late) {
      const { businessId, id } = attempt;
      const detail = {
        confirmedAt: attempt.confirmedAt?.toISOString() ?? null,
        due: netOf(attempt).toString(),
        missing: true,
      };
      const raised = await withTenant(businessId, async (tx) => {
        const moved = await tx.paymentAttempt.updateMany({
          data: { settlementStatus: "MISMATCH" },
          where: { businessId, id, settlementStatus: "UNSETTLED" },
        });
        if (moved.count === 0) return null;
        return raiseException(tx, {
          attemptId: id,
          businessId,
          detail,
          kind: "SETTLEMENT_MISMATCH",
          saleId: attempt.tender?.saleId ?? null,
        });
      });
      if (raised === null) continue;
      this.counts.mismatched++;
      if (raised) this.counts.exceptions++;
      this.found.push({
        attemptId: id,
        detail,
        finding: "SETTLEMENT_MISMATCH",
        reference: attempt.requestReference,
        shop: businessId,
      });
    }
  }
}

/**
 * Runs one reconciliation and keeps what it read and found. A provider
 * whose records cannot be read fails the run loudly; nothing it had already
 * done is undone, and the next run reads the same days again.
 */
export async function reconcile(
  options: ReconcileOptions,
): Promise<ReconcileResult> {
  const provider = collectionProvider();
  const now = options.now ?? new Date();
  const window = {
    from: new Date(
      now.getTime() - (await setting("recon.window_days")) * DAY_MS,
    ),
    to: now,
  };
  const runId = newId();
  await opsDb.reconciliationRun.create({
    data: {
      id: runId,
      provider: provider.key,
      startedBy: options.by ?? null,
      trigger: options.trigger,
      windowFrom: window.from,
      windowTo: window.to,
    },
  });
  const run = new Run(provider, now, options.only);
  let failure: null | string = null;
  try {
    for await (const txn of provider.listTransactions(window)) {
      run.counts.transactions++;
      await run.transaction(txn);
    }
    await run.unresolved();
    for await (const payout of provider.listSettlements(
      window,
      await payeesOf(provider.key),
    )) {
      run.counts.settlements++;
      await run.payout(payout);
    }
    await run.unpaid();
  } catch (error) {
    failure = error instanceof Error ? error.message : "unknown";
    reportError(error, { runId }, "reconciliation run failed");
    alert("reconciliation run failed", { runId });
  }
  await opsDb.reconciliationItem.createMany({
    data: run.found.map((one) => ({
      attemptId: one.attemptId ?? null,
      detail: one.detail ?? {},
      finding: one.finding,
      id: newId(),
      reference: one.reference.slice(0, 120),
      runId,
      shop: one.shop ?? null,
    })),
  });
  const status = failure === null ? "COMPLETED" : "FAILED";
  await opsDb.reconciliationRun.update({
    data: {
      counts: { ...run.counts },
      error: failure?.slice(0, 300) ?? null,
      finishedAt: new Date(),
      status,
    },
    where: { id: runId },
  });
  return { counts: run.counts, runId, status };
}

/**
 * The nightly run. Skipped for a provider whose records live only in the
 * process that made the charges: from the worker it would find nothing,
 * and call every payment's payout missing.
 */
export const reconcileNightly = (): Promise<
  ReconcileResult | { skipped: true }
> =>
  collectionProvider().ephemeral
    ? Promise.resolve({ skipped: true })
    : reconcile({ trigger: "SCHEDULED" });
