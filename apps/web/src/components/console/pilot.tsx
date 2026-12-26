"use client";

import type { PilotWeek } from "@omari/core";
import Link from "next/link";

import {
  FiguresSkeleton,
  Loading,
  PanelSkeleton,
  TableSkeleton,
} from "@/components/skeletons";
import { ListState } from "@/components/business/shared";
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
      <div className="grid gap-1">
        <p className="type-eyebrow">
          <Link href="/console/pilot" className="underline underline-offset-4">
            Pilot
          </Link>
        </p>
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

const WEEK_WORDS = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});

/** A share to one decimal, never rounded up to a target it did not reach. */
export const share = (part: number, whole: number): string =>
  `${String(Math.floor((part * 1000) / whole) / 10)}%`;

/** One measure: what it came to, what stands behind it, and whether the target was met. */
function measure(
  part: number,
  whole: number,
  target: number,
  of: string,
  nothing: string,
): [value: string, behind: string] {
  if (whole === 0) return ["Nothing to measure", nothing];
  const met = part * 100 >= target * whole;
  return [
    share(part, whole),
    `${count(part)} of ${count(whole)} ${of}. ${met ? "At or above" : "Below"} the target of ${String(target)}%`,
  ];
}

/** One week's measures, each beside its target (design 1.7). */
function Week({
  approved,
  current,
  week,
}: {
  approved: number;
  current: boolean;
  week: PilotWeek;
}) {
  const none = (n: number, what: string): [string, string] => [
    count(n),
    n === 0 ? "None, which is the target" : `${what}. The target is none`,
  ];
  const facts: [label: string, value: string, behind: string][] = [
    [
      "Payments final within 5 minutes",
      ...measure(
        week.payments.withinFiveMinutes,
        week.payments.approved,
        98,
        "payments customers approved",
        "No customer approved a payment this week",
      ),
    ],
    [
      "Provider payments with no record here",
      ...none(week.unmatched.orphans, "Each is under Exceptions"),
    ],
    [
      "Payments taken twice",
      ...none(week.unmatched.duplicates, "Each is under Exceptions"),
    ],
    [
      "Stock counts that matched the book",
      ...measure(
        week.stock.matched,
        week.stock.counted,
        90,
        "lines counted, exactly",
        "No stock was counted this week",
      ),
    ],
    [
      "Businesses selling on 5 days or more",
      ...measure(
        week.usage.sellingFiveDays,
        approved,
        70,
        "businesses approved now",
        "No business is approved yet",
      ),
    ],
    [
      "Text messages delivered",
      ...measure(
        week.sms.delivered,
        week.sms.accepted,
        90,
        "messages a provider accepted",
        "No text message was sent this week",
      ),
    ],
  ];
  return (
    <section className="grid gap-3 panel">
      <h2 className="type-section-title">
        Week of {WEEK_WORDS.format(new Date(`${week.weekStart}T00:00:00Z`))}
        {current ? ", so far" : ""}
      </h2>
      <dl className="grid gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {facts.map(([label, value, behind]) => (
          <div key={label} className="grid min-w-0 content-start gap-0.5">
            <dt className="type-help">{label}</dt>
            <dd className="type-body font-semibold">{value}</dd>
            <dd className="type-help [overflow-wrap:anywhere]">{behind}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * UI-SPEC 4.10 item 261: the pilot's targets (design 1.7), week by week,
 * from Omari's own records.
 */
export function PilotMeasures() {
  const found = usePilotMeasuresQuery();
  const view = found.data;
  const stale = useStalePhonesQuery().data;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Pilot measures</h1>
        <p className="type-help max-w-prose">
          The last eight weeks against the pilot&apos;s targets, Monday to
          Sunday, newest first. A stock count is measured as an exact match
          until a tolerance is agreed. Two targets are not counted here:
          opt-outs honoured, and a bank officer&apos;s review of a sample
          report.
        </p>
      </div>
      {/* Sales on a phone that has not synced are in none of the figures below. */}
      {stale ? (
        <p className="type-body">
          {stale.phones.length === 0
            ? "Every phone has sent what it sold in the last day."
            : `${stale.more ? "More than " : ""}${String(stale.phones.length)} ${stale.phones.length === 1 ? "phone is" : "phones are"} holding sales made more than a day ago.`}{" "}
          <Link
            href="/console/pilot/phones"
            className="font-semibold underline underline-offset-4"
          >
            Phones not synced
          </Link>
        </p>
      ) : null}
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading className="gap-3">
            <PanelSkeleton>
              <FiguresSkeleton />
            </PanelSkeleton>
            <PanelSkeleton>
              <FiguresSkeleton />
            </PanelSkeleton>
          </Loading>
        }
      />
      {view ? (
        <div className="grid gap-3">
          {view.weeks.map((week, at) => (
            <Week
              key={week.weekStart}
              approved={view.approvedBusinesses}
              current={at === 0}
              week={week}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
