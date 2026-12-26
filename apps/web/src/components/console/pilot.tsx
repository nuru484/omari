"use client";

import { PageBody } from "@/components/page-skeletons";
import type { PilotWeek } from "@omari/core";
import { Check, ChevronRight, Minus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import { BackTo } from "@/components/business/detail";
import { ListState } from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/select-field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  usePilotMeasuresQuery,
  useStalePhonesQuery,
} from "@/redux/console-api";

import { cn } from "@/lib/utils";

import { age } from "./shared";

const count = (n: number) => n.toLocaleString("en-GH");

/**
 * UI-SPEC 4.10 item 262: the phones holding sales they have not sent for
 * more than a day, the longest-waiting first. Whom to call is on the
 * business's own page, which asks for a reason.
 */
export function StalePhones() {
  const found = useStalePhonesQuery();
  const rows = found.data?.phones ?? [];
  const more = found.data?.more ?? false;
  const phoneWords = (row: (typeof rows)[number]) =>
    row.name ? `${row.code}, ${row.name}` : row.code;
  const held = (row: (typeof rows)[number]) =>
    row.queued === null ? "Not said" : count(row.queued);
  return (
    <section className="grid gap-4">
      <BackTo href="/console/pilot" />
      <div className="grid gap-1">
        <h1 className="type-page-title">Phones not synced</h1>
        <p className="type-help max-w-prose">
          Phones holding sales they made more than a day ago and have not sent.
          Until a phone syncs, those sales are on that phone and nowhere else.
          Open the business to see whom to call.
          {rows.length > 0
            ? ` ${more ? `The ${String(rows.length)} that have waited longest.` : `${String(rows.length)} ${rows.length === 1 ? "phone" : "phones"}.`}`
            : ""}
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "Every phone has sent what it sold in the last day."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={[
              "Business",
              "Phone",
              "Holding sales for",
              "Held",
              "Last seen",
              "App",
            ]}
          />
        }
      />
      {rows.length > 0 ? (
        <>
          {/* Six columns need the room: the list stays until there is some. */}
          <ul className="grid gap-3 xl:hidden">
            {rows.map((row) => (
              <li key={row.deviceId} className="list-line grid gap-1">
                <Link
                  href={`/console/businesses/${row.businessId}`}
                  className="type-body font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                >
                  {row.businessName}
                </Link>
                <p className="type-body [overflow-wrap:anywhere]">
                  {phoneWords(row)}, at {row.branch}
                </p>
                <p className="type-help">
                  Holding sales for {age(row.oldestQueuedAt)}. Held: {held(row)}
                  .{" "}
                  {row.lastSeenAt
                    ? `Last seen ${age(row.lastSeenAt)} ago`
                    : "Never seen"}
                  {row.appVersion ? `, app ${row.appVersion}` : ""}.
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden xl:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/5">Business</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Holding sales for</TableHead>
                <TableHead>Held</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead>App</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.deviceId}>
                  <TableCell className="w-2/5 whitespace-normal [overflow-wrap:anywhere]">
                    <Link
                      href={`/console/businesses/${row.businessId}`}
                      className="font-semibold underline underline-offset-4"
                    >
                      {row.businessName}
                    </Link>
                    <p className="type-help">{row.branch}</p>
                  </TableCell>
                  <TableCell className="min-w-32 whitespace-normal">
                    {phoneWords(row)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {age(row.oldestQueuedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {held(row)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.lastSeenAt ? `${age(row.lastSeenAt)} ago` : "Never"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.appVersion ?? "Not said"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
    </section>
  );
}

const day = (options: Intl.DateTimeFormatOptions) => {
  const words = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    timeZone: "UTC",
    ...options,
  });
  return (monday: string) => words.format(new Date(`${monday}T00:00:00Z`));
};
const LONG = day({ month: "long", year: "numeric" });
const SHORT = day({ month: "short" });

/** A share to one decimal, never rounded up to a target it did not reach. */
export const share = (part: number, whole: number): string =>
  `${String(Math.floor((part * 1000) / whole) / 10)}%`;

interface Measure {
  /** What stands behind the figure. */
  behind: string;
  /** Where a miss is looked into. */
  href?: string;
  label: string;
  /** Null when the week gave nothing to measure. */
  met: boolean | null;
  /** How far along the bar it came, of 100; null for a count. */
  reached: null | number;
  /** The label, for the head of a column. */
  short: string;
  target: string;
  /** The target's own place on the bar, of 100. */
  targetAt: number;
  value: string;
}

/** A week's six measures, each against its target (design 1.7). */
export function measuresOf(week: PilotWeek, approved: number): Measure[] {
  const part = (
    label: string,
    short: string,
    [reached, whole]: [number, number],
    target: number,
    of: string,
    nothing: string,
  ): Measure => ({
    behind:
      whole === 0 ? nothing : `${count(reached)} of ${count(whole)} ${of}`,
    label,
    met: whole === 0 ? null : reached * 100 >= target * whole,
    reached: whole === 0 ? null : (reached * 100) / whole,
    short,
    target: `${String(target)}%`,
    targetAt: target,
    value: whole === 0 ? "None" : share(reached, whole),
  });
  const none = (
    label: string,
    short: string,
    n: number,
    behind: string,
  ): Measure => ({
    behind,
    label,
    met: n === 0,
    reached: null,
    short,
    target: "0",
    targetAt: 0,
    value: count(n),
    ...(n > 0 ? { href: "/console/exceptions" } : {}),
  });
  return [
    part(
      "Paid within 5 minutes",
      "Payments on time",
      [week.payments.withinFiveMinutes, week.payments.approved],
      98,
      "approved payments",
      "No payment was approved",
    ),
    none(
      "Not recorded in Omari",
      "Not recorded",
      week.unmatched.orphans,
      "Found at the provider only",
    ),
    none(
      "Paid twice",
      "Paid twice",
      week.unmatched.duplicates,
      "For the same sale",
    ),
    part(
      "Stock counts matched",
      "Stock matched",
      [week.stock.matched, week.stock.counted],
      90,
      "lines counted",
      "No stock was counted",
    ),
    part(
      "Selling 5 days a week",
      "Selling 5 days",
      [week.usage.sellingFiveDays, approved],
      70,
      "approved businesses",
      "No business is approved yet",
    ),
    part(
      "Texts delivered",
      "Texts delivered",
      [week.sms.delivered, week.sms.accepted],
      90,
      "messages sent",
      "No message was sent",
    ),
  ];
}

/** How many of a week's measures reached their target, of those there was anything to measure. */
const score = (measures: readonly Measure[]) => {
  const measured = measures.filter(({ met }) => met !== null);
  return `${String(measured.filter(({ met }) => met).length)} of ${String(measured.length)} on target`;
};

function Standing({ met }: { met: boolean | null }) {
  if (met === null) return <Badge variant="secondary">Nothing yet</Badge>;
  return met ? (
    <Badge variant="success">
      <Check aria-hidden />
      On target
    </Badge>
  ) : (
    <Badge variant="warning">
      <TriangleAlert aria-hidden />
      Missed
    </Badge>
  );
}

function MeasureCard({ measure }: { measure: Measure }) {
  const { behind, href, label, met, reached, target, targetAt, value } =
    measure;
  return (
    <li className="panel flex min-w-0 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <h3 className="type-body font-medium">{label}</h3>
        <Standing met={met} />
      </div>
      <p className="text-3xl leading-none font-semibold tracking-tight tabular-nums">
        {value}
      </p>
      {targetAt > 0 ? (
        <div aria-hidden className="relative h-2 rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full",
              met ? "bg-success" : "bg-warning",
            )}
            style={{ width: `${String(reached ?? 0)}%` }}
          />
          {/* Where the target stands. */}
          <span
            className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground"
            style={{ left: `${String(targetAt)}%` }}
          />
        </div>
      ) : null}
      <div className="type-help mt-auto flex flex-wrap justify-between gap-x-3">
        {href ? (
          <Link href={href} className="underline underline-offset-4">
            See them in Exceptions
          </Link>
        ) : (
          <span>{behind}</span>
        )}
        <span>Target {target}</span>
      </div>
    </li>
  );
}

/** A figure in the table of weeks: a miss is marked, not only coloured. */
function Figure({ measure: { met, value } }: { measure: Measure }) {
  if (met === null)
    return (
      <span className="text-muted-foreground">
        <Minus aria-hidden className="inline size-4" />
        <span className="sr-only">Nothing to measure</span>
      </span>
    );
  return (
    <span
      className={cn(
        "inline-flex items-baseline gap-1.5 tabular-nums",
        !met && "font-semibold text-warning",
      )}
    >
      {met ? null : (
        <TriangleAlert aria-hidden className="size-3.5 self-center" />
      )}
      {value}
      {met ? null : <span className="sr-only">, missed</span>}
    </span>
  );
}

/** Every week in one table, so a measure is read down its column. */
function Weeks({
  weeks,
}: {
  weeks: readonly { measures: Measure[]; week: PilotWeek }[];
}) {
  const [first] = weeks;
  return (
    <section className="grid gap-3">
      <h2 className="type-section-title">Week by week</h2>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {weeks.map(({ measures, week }, at) => (
          <li key={week.weekStart} className="list-line grid gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="type-body font-semibold">
                {at === 0 ? "This week" : `Week of ${SHORT(week.weekStart)}`}
              </p>
              <p className="type-help">{score(measures)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              {measures.map((measure) => (
                <div key={measure.short}>
                  <dt className="type-help">{measure.short}</dt>
                  <dd className="type-body">
                    <Figure measure={measure} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead>Week of</TableHead>
            {first?.measures.map(({ short }) => (
              <TableHead key={short} className="text-right whitespace-normal">
                {short}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {weeks.map(({ measures, week }, at) => (
            <TableRow key={week.weekStart}>
              <TableCell className="whitespace-nowrap">
                <p className="font-medium">{SHORT(week.weekStart)}</p>
                {at === 0 ? <p className="type-help">So far</p> : null}
              </TableCell>
              {measures.map((measure) => (
                <TableCell key={measure.short} className="text-right">
                  <Figure measure={measure} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

/**
 * UI-SPEC 4.10 item 261: the pilot's targets (design 1.7) from Omari's own
 * records. One week in full, then every week side by side.
 */
export function PilotMeasures() {
  const id = useId();
  const found = usePilotMeasuresQuery();
  const stale = useStalePhonesQuery().data;
  const [picked, setPicked] = useState(0);
  const view = found.data;
  const weeks = (view?.weeks ?? []).map((week) => ({
    measures: measuresOf(week, view?.approvedBusinesses ?? 0),
    week,
  }));
  const chosen = weeks[picked];
  const waiting = stale?.phones.length ?? 0;
  return (
    <section className="grid gap-6">
      <h1 className="sr-only">Pilot</h1>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="pilot" side="console" />}
      />
      {chosen ? (
        <>
          <div className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="grid gap-0.5">
                <h2 className="text-2xl leading-tight font-semibold tracking-tight">
                  {score(chosen.measures)}
                </h2>
                <p className="type-help">
                  Monday to Sunday, from {LONG(chosen.week.weekStart)}
                  {picked === 0 ? ", so far" : ""}
                </p>
              </div>
              <div className="grid gap-1.5 max-sm:w-full sm:w-52">
                <label htmlFor={id} className="type-label">
                  Week
                </label>
                <SelectField
                  id={id}
                  value={String(picked)}
                  onChange={(next) => {
                    setPicked(Number(next));
                  }}
                >
                  {weeks.map(({ week }, at) => (
                    <option key={week.weekStart} value={String(at)}>
                      {at === 0
                        ? "This week"
                        : at === 1
                          ? "Last week"
                          : `Week of ${SHORT(week.weekStart)}`}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            {/* What a phone has not sent is in none of these figures. */}
            {waiting > 0 ? (
              <Link
                href="/console/pilot/phones"
                className="flex items-center gap-3 rounded-[14px] bg-warning-tint px-4 py-3 transition-surface outline-none hover:brightness-98 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TriangleAlert
                  aria-hidden
                  className="size-5 flex-none text-warning"
                />
                <span className="type-body min-w-0 flex-1">
                  <span className="font-semibold">
                    {stale?.more ? "More than " : ""}
                    {count(waiting)}{" "}
                    {waiting === 1 ? "phone has" : "phones have"} not sent all
                    sales.
                  </span>{" "}
                  Those sales are missing from these figures.
                </span>
                <ChevronRight aria-hidden className="size-5 flex-none" />
              </Link>
            ) : null}
            <ul className="grid gap-4 @[36rem]/main:grid-cols-2 @[60rem]/main:grid-cols-3">
              {chosen.measures.map((measure) => (
                <MeasureCard key={measure.label} measure={measure} />
              ))}
            </ul>
          </div>
          <Weeks weeks={weeks} />
          <p className="type-help max-w-prose">
            A stock count matches only when it is exact. Two targets are checked
            by hand: opt-outs honoured, and a bank officer&apos;s review of a
            sample report.
          </p>
        </>
      ) : null}
    </section>
  );
}
