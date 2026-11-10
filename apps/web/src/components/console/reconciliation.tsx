"use client";

import {
  findingWord,
  Money,
  type ReconciliationCounts,
  type ReconciliationItemView,
  type ReconciliationRunView,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useReconciliationRunQuery,
  useReconciliationRunsQuery,
  useRunReconciliationMutation,
} from "@/redux/console-api";

import { Pager, when } from "./shared";

const outcome = (run: ReconciliationRunView) =>
  run.status === "COMPLETED" ? (
    <Badge variant="success">Completed</Badge>
  ) : run.status === "FAILED" ? (
    <Badge variant="destructive">Failed</Badge>
  ) : (
    <Badge variant="secondary">Running</Badge>
  );

const startedHow = (run: ReconciliationRunView) =>
  run.trigger === "SCHEDULED" ? "Nightly" : "Run by an operator";

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/** What a run did, in one line: only what it found is said. */
function summary(counts: Partial<ReconciliationCounts>): string {
  const said = [
    counts.applied
      ? plural(counts.applied, "payment moved on", "payments moved on")
      : null,
    counts.settled
      ? plural(counts.settled, "payment paid out", "payments paid out")
      : null,
    counts.mismatched
      ? plural(counts.mismatched, "payout to check", "payouts to check")
      : null,
    counts.orphans
      ? plural(counts.orphans, "stray record", "stray records")
      : null,
    counts.exceptions
      ? plural(counts.exceptions, "exception raised", "exceptions raised")
      : null,
  ].filter(Boolean);
  return said.length > 0 ? said.join(", ") : "Nothing to put right";
}

const read = (counts: Partial<ReconciliationCounts>) =>
  `${plural(counts.transactions ?? 0, "payment", "payments")} and ${plural(counts.settlements ?? 0, "payout", "payouts")} read`;

/**
 * UI-SPEC 4.4 item 157: reconciliation runs, newest first, with what each
 * read and found, and Run now. A run compares Omari's payments with the
 * provider's own records and with what the provider has paid out.
 */
export function ReconciliationRuns() {
  const [after, setAfter] = useState<string>();
  const runs = useReconciliationRunsQuery(after);
  const [runNow, running] = useRunReconciliationMutation();
  const rows = runs.data?.runs ?? [];
  return (
    <section className="grid gap-4">
      <div className="grid gap-3 sm:flex sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <h1 className="type-page-title">Reconciliation</h1>
          <p className="type-help max-w-prose">
            Each run compares Omari&apos;s payments with the provider&apos;s own
            records and with what it has paid out, over the last days again.
            What it cannot put right by itself goes to Exceptions.
          </p>
        </div>
        <Button
          className="w-full sm:w-auto"
          disabled={running.isLoading}
          onClick={() => {
            void runNow();
          }}
        >
          {running.isLoading ? "Running" : "Run now"}
        </Button>
      </div>
      <ChangeError error={running.error} />
      <ListState
        error={runs.error}
        loading={runs.isLoading}
        onRetry={() => void runs.refetch()}
        empty={
          runs.data && rows.length === 0
            ? "No run yet. The first runs tonight, or press Run now."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((run) => (
              <li key={run.id} className="grid gap-1 border-b pb-3">
                <Link
                  href={`/console/reconciliation/${run.id}`}
                  className="type-body font-semibold underline underline-offset-4"
                >
                  {when(run.startedAt)}
                </Link>
                <p className="type-help">
                  {startedHow(run)}. {read(run.counts)}
                </p>
                <p className="type-body [overflow-wrap:anywhere]">
                  {run.status === "FAILED"
                    ? (run.error ?? "The run did not finish.")
                    : summary(run.counts)}
                </p>
                <div>{outcome(run)}</div>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead>How</TableHead>
                <TableHead>Read</TableHead>
                <TableHead className="w-2/5">Found</TableHead>
                <TableHead>Outcome</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((run) => (
                <TableRow key={run.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`/console/reconciliation/${run.id}`}
                      className="font-semibold underline underline-offset-4"
                    >
                      {when(run.startedAt)}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {startedHow(run)}
                  </TableCell>
                  <TableCell>{read(run.counts)}</TableCell>
                  <TableCell className="w-2/5 whitespace-normal [overflow-wrap:anywhere]">
                    {run.status === "FAILED"
                      ? (run.error ?? "The run did not finish.")
                      : summary(run.counts)}
                  </TableCell>
                  <TableCell>{outcome(run)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={after}
        busy={runs.isFetching}
        next={runs.data?.next}
        onPage={setAfter}
        words={{ first: "Newest runs", more: "Older runs" }}
      />
    </section>
  );
}

const AMOUNT_WORDS: Record<string, string> = {
  amount: "Amount",
  asked: "Asked",
  confirmed: "Provider says",
  due: "Due",
  expected: "Expected",
  paid: "Paid out",
};

/** A finding's amounts in cedis, and the rest of what it noted in plain words. */
function detailOf(item: ReconciliationItemView): string {
  const { detail } = item;
  const parts = Object.entries(AMOUNT_WORDS).flatMap(([key, label]) => {
    const value = detail[key];
    return typeof value === "string" && /^\d+$/.test(value)
      ? [`${label} ${Money.format(Money.fromWire(value))}`]
      : [];
  });
  if (typeof detail.payments === "number")
    parts.push(plural(detail.payments, "payment", "payments"));
  if (detail.missing === true) parts.push("No payout has come");
  if (typeof detail.exception === "string")
    parts.push(`Left an exception: ${findingWord(detail.exception)}`);
  if (Array.isArray(detail.unknown) && detail.unknown.length > 0)
    parts.push(
      plural(detail.unknown.length, "payment", "payments") +
        " Omari cannot place",
    );
  return parts.join(". ");
}

/** One run: when, over which days, what it read, and each thing it found. */
export function ReconciliationRunRecord() {
  const { runId } = useParams<{ runId: string }>();
  const found = useReconciliationRunQuery(runId);
  const run = found.data?.run;
  const items = found.data?.items ?? [];
  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href="/console/reconciliation"
          className="type-help w-fit hover:underline"
        >
          Back to reconciliation
        </Link>
        <h1 className="type-page-title">Reconciliation run</h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {run ? (
        <>
          <dl className="grid max-w-prose gap-3">
            {(
              [
                ["Started", `${when(run.startedAt)}. ${startedHow(run)}`],
                [
                  "Days read",
                  `${when(run.windowFrom)} to ${when(run.windowTo)}`,
                ],
                ["Read", read(run.counts)],
                [
                  "Found",
                  run.status === "FAILED"
                    ? (run.error ?? "The run did not finish.")
                    : summary(run.counts),
                ],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="grid gap-0.5 min-[480px]:grid-cols-[8rem_minmax(0,1fr)] min-[480px]:gap-3"
              >
                <dt className="type-help">{label}</dt>
                <dd className="type-body [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
            <div>{outcome(run)}</div>
          </dl>
          <div className="grid gap-3">
            <h2 className="type-section-title">What it found</h2>
            {items.length === 0 ? (
              <p className="type-help">
                {run.status === "FAILED"
                  ? "The run stopped before it found anything. The next run reads the same days again."
                  : "Nothing: Omari and the provider agreed on everything it read."}
              </p>
            ) : (
              <ul className="grid gap-3">
                {items.map((item) => (
                  <li key={item.id} className="grid gap-0.5 border-b pb-3">
                    <p className="type-body font-semibold">
                      {findingWord(item.finding)}
                    </p>
                    <p className="type-body [overflow-wrap:anywhere]">
                      {item.business ?? "No business of Omari's"}
                    </p>
                    {detailOf(item) ? (
                      <p className="type-help [overflow-wrap:anywhere]">
                        {detailOf(item)}
                      </p>
                    ) : null}
                    <p className="type-identifier [overflow-wrap:anywhere]">
                      {item.reference}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {items.length >= 200 ? (
              <p className="type-help">
                The first 200 findings. The rest are in Exceptions.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
