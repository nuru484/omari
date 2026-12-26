import {
  AppError,
  type ReconciliationCounts,
  type ReconciliationItemView,
  type ReconciliationRunView,
} from "@omari/core";
import { pageSize } from "../../platform/page-size";

import type { ReconciliationRun } from "../../../generated/prisma/client";

import { reconcile } from "../payments";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

const PERMISSION = "payment.reconcile" as const;
/** A run still going after this long has died: another may start. */
const STALE_MS = 15 * 60_000;
/** ponytail: a run's first findings; a longer run is read by exception, in the queue. */
const MOST_ITEMS = 200;

const toView = (run: ReconciliationRun): ReconciliationRunView => ({
  counts: run.counts as unknown as ReconciliationCounts,
  error: run.error,
  finishedAt: run.finishedAt?.toISOString() ?? null,
  id: run.id,
  provider: run.provider,
  startedAt: run.startedAt.toISOString(),
  startedBy: run.startedBy,
  status: run.status,
  trigger: run.trigger,
  windowFrom: run.windowFrom.toISOString(),
  windowTo: run.windowTo.toISOString(),
});

/** Reconciliation runs, newest first, 50 at a time (UI-SPEC item 157). */
export const reconciliationRuns = (
  operator: OperatorContext,
  after?: string,
): Promise<{ next: null | string; runs: ReconciliationRunView[] }> =>
  withOperatorScope(operator, { permission: PERMISSION }, async (tx) => {
    const rows = await tx.reconciliationRun.findMany({
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: after ? { id: { lt: after } } : {},
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      runs: page.map(toView),
    };
  });

/** One run and what it found, each finding with the business it concerns. */
export const reconciliationRun = (
  operator: OperatorContext,
  runId: string,
): Promise<{ items: ReconciliationItemView[]; run: ReconciliationRunView }> =>
  withOperatorScope(operator, { permission: PERMISSION }, async (tx) => {
    const run = await tx.reconciliationRun.findUnique({ where: { id: runId } });
    if (!run) throw new AppError("NOT_FOUND", "no such run");
    const items = await tx.reconciliationItem.findMany({
      orderBy: { id: "asc" },
      take: MOST_ITEMS,
      where: { runId },
    });
    const shops = [...new Set(items.flatMap((item) => item.shop ?? []))];
    const names = new Map(
      (
        await tx.business.findMany({
          select: { id: true, name: true },
          where: { id: { in: shops } },
        })
      ).map((business) => [business.id, business.name]),
    );
    return {
      items: items.map((item) => ({
        business: item.shop ? (names.get(item.shop) ?? null) : null,
        detail: item.detail as Record<string, unknown>,
        finding: item.finding,
        id: item.id,
        reference: item.reference,
      })),
      run: toView(run),
    };
  });

/**
 * Runs a reconciliation now, in the operator's name (item 157). One at a
 * time: a second press while one is going is refused.
 *
 * ponytail: the run happens in the request. At the pilot's volume it takes
 * seconds; a queue takes it over when a run outgrows a request.
 */
export async function runReconciliation(
  operator: OperatorContext,
): Promise<ReconciliationRunView> {
  await withOperatorScope(operator, { permission: PERMISSION }, async (tx) => {
    const going = await tx.reconciliationRun.count({
      where: {
        startedAt: { gt: new Date(Date.now() - STALE_MS) },
        status: "RUNNING",
      },
    });
    if (going > 0)
      throw new AppError("CONFLICT", "a reconciliation run is under way");
    await auditAs(tx, operator, {
      action: "reconciliation.run_requested",
      resource: { id: operator.id, type: "operator" },
    });
  });
  const { runId } = await reconcile({ by: operator.id, trigger: "ON_DEMAND" });
  return (await reconciliationRun(operator, runId)).run;
}
