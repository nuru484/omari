"use client";

import type { BusinessStatus } from "@omari/core";
import { Banknote, Receipt, Smartphone, Store } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import {
  BarList,
  Panel,
  Share,
  Tile,
  Trend,
} from "@/components/reports/charts";
import { presets } from "@/components/reports/reports";
import { todayInGhana } from "@/components/stock/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { columns } from "@/lib/chart";
import { cn } from "@/lib/utils";
import { usePlatformReportQuery } from "@/redux/console-api";

import { statusWord } from "./shared";

const count = (n: number) => n.toLocaleString("en-GH");
const plural = (n: number, one: string, many: string) =>
  `${count(n)} ${n === 1 ? one : many}`;
const cedis = (pesewas: number) => money(String(Math.round(pesewas)));
const link = "type-help underline underline-offset-4 hover:text-foreground";

const SERIES = [
  { label: "Confirmed by the provider", tone: "s1" },
  { label: "Recorded by the shops", tone: "s2" },
  { label: "On credit", tone: "s3" },
] as const;

/** Where a business stands, in the order an application travels. */
const ORDER: BusinessStatus[] = [
  "APPROVED",
  "SUBMITTED",
  "IN_REVIEW",
  "NEEDS_INFO",
  "DRAFT",
  "SUSPENDED",
  "REJECTED",
  "CLOSED",
];

/**
 * The whole of Omari over the days chosen: what every business sold, the
 * mobile money that went through, who sold most, where businesses stand
 * and the messages sent. Sales are read from the same figures each
 * business's own reports show, so the two cannot differ.
 */
export function PlatformReports() {
  const id = useId();
  const today = todayInGhana();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const ordered = from !== "" && to !== "" && from <= to;
  const found = usePlatformReportQuery({ from, to }, { skip: !ordered });
  const r = found.data;
  const approved =
    r?.businesses.byStatus.find((row) => row.status === "APPROVED")?.count ?? 0;
  const done = r ? r.payments.succeeded + r.payments.failed : 0;
  const unreported = r
    ? r.messages.sent - r.messages.delivered - r.messages.failed
    : 0;

  return (
    <section className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="type-page-title">Reports</h1>
        <p className="type-help max-w-prose">
          Every business on Omari together, for the days you choose. What Omari
          itself earned is under{" "}
          <Link
            href="/console/revenue"
            className="underline underline-offset-4"
          >
            Revenue
          </Link>
          .
        </p>
      </div>

      <div className="grid gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {presets(today).map((preset) => (
            <Button
              key={preset.label}
              size="sm"
              variant={
                from === preset.from && to === preset.to ? "default" : "outline"
              }
              aria-pressed={from === preset.from && to === preset.to}
              onClick={() => {
                setFrom(preset.from);
                setTo(preset.to);
              }}
            >
              {preset.label}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 @md/main:grid-cols-2 @3xl/main:max-w-xl">
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-from`}>From</FieldLabel>
            <Input
              id={`${id}-from`}
              type="date"
              value={from}
              max={today}
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            />
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-to`}>To</FieldLabel>
            <Input
              id={`${id}-to`}
              type="date"
              value={to}
              max={today}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            />
          </Field>
        </div>
      </div>

      {ordered ? (
        <ListState
          error={found.error}
          loading={false}
          onRetry={() => void found.refetch()}
        />
      ) : (
        <Alert variant="destructive">
          <AlertDescription>
            The first day is after the last. Choose days in order.
          </AlertDescription>
        </Alert>
      )}

      {!ordered || found.error ? null : !r ? (
        <div role="status" aria-label="Loading" className="grid gap-5">
          <div className="grid gap-3 @md/main:grid-cols-2 @5xl/main:grid-cols-4">
            {[0, 1, 2, 3].map((at) => (
              <Skeleton key={at} className="h-28 rounded-surface" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-surface" />
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-5 transition-opacity",
            found.isFetching && "opacity-60",
          )}
        >
          <div className="grid gap-3 @md/main:grid-cols-2 @5xl/main:grid-cols-4">
            <Tile icon={Receipt} label="Sold" value={money(r.totals.total)}>
              <span className="type-help">
                {plural(r.totals.sales, "sale", "sales")};{" "}
                {money(r.totals.returned)} returned
              </span>
            </Tile>
            <Tile
              icon={Store}
              label="Businesses that sold"
              value={count(r.businesses.selling)}
            >
              <span className="type-help">
                Of{" "}
                {plural(approved, "approved business", "approved businesses")}
              </span>
            </Tile>
            <Tile
              icon={Smartphone}
              label="Mobile money that went through"
              value={money(r.payments.amount)}
            >
              <span className="type-help">
                {done > 0
                  ? `${String(Math.round((r.payments.succeeded * 1000) / done) / 10)}% of ${plural(done, "finished try", "finished tries")}`
                  : "No try finished in these days"}
              </span>
            </Tile>
            <Tile
              icon={Banknote}
              label="Omari's fee on it"
              value={money(r.payments.fees)}
            >
              <Link href="/console/revenue" className={link}>
                Everything Omari earned
              </Link>
            </Tile>
          </div>

          <Panel title="Sales over these days">
            <Trend
              label="What every business sold over these days, by what stands behind the money"
              empty="No business sold anything in these days."
              format={cedis}
              series={SERIES}
              columns={columns(
                r.days.map((day) => ({
                  day: day.day,
                  values: [
                    Number(day.verified),
                    Number(day.reported),
                    Number(day.credit),
                  ],
                })),
                from,
                to,
              )}
            />
          </Panel>

          <div className="grid gap-5 @4xl/main:grid-cols-2">
            <Panel
              title="Who sold most"
              action={
                <Link href="/console/businesses" className={link}>
                  Open businesses
                </Link>
              }
            >
              {r.top.length === 0 ? (
                <p className="type-help">
                  No business sold anything in these days.
                </p>
              ) : (
                <BarList
                  rows={r.top.map((row) => ({
                    label: row.name,
                    note: plural(row.sales, "sale", "sales"),
                    text: money(row.total),
                    value: Number(row.total),
                  }))}
                />
              )}
            </Panel>

            <div className="grid content-start gap-5">
              <Panel title="Mobile money">
                {r.payments.attempts === 0 ? (
                  <p className="type-help">
                    No customer started a mobile money payment in these days.
                  </p>
                ) : (
                  <>
                    <Share
                      parts={[
                        {
                          label: "Went through",
                          text: count(r.payments.succeeded),
                          tone: "good",
                          value: r.payments.succeeded,
                        },
                        {
                          label: "Did not go through",
                          text: count(r.payments.failed),
                          tone: "bad",
                          value: r.payments.failed,
                        },
                        {
                          label: "Still waiting",
                          text: count(r.payments.waiting),
                          tone: "quiet",
                          value: r.payments.waiting,
                        },
                      ]}
                    />
                    <ul className="grid gap-1 border-t pt-3">
                      {r.payments.byNetwork.map((row) => (
                        <li
                          key={row.network}
                          className="type-help flex flex-wrap justify-between gap-x-3"
                        >
                          <span className="font-medium text-foreground">
                            {row.network}
                          </span>
                          <span className="tabular-nums">
                            {count(row.succeeded)} went through,{" "}
                            {count(row.failed)} did not
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Panel>

              <Panel title="Messages sent for businesses">
                {r.messages.sent === 0 ? (
                  <p className="type-help">
                    No provider took a message in these days.
                  </p>
                ) : (
                  <Share
                    parts={[
                      {
                        label: "Reported delivered",
                        text: count(r.messages.delivered),
                        tone: "good",
                        value: r.messages.delivered,
                      },
                      {
                        label: "Reported not delivered",
                        text: count(r.messages.failed),
                        tone: "bad",
                        value: r.messages.failed,
                      },
                      {
                        label: "No report yet",
                        text: count(unreported),
                        tone: "quiet",
                        value: unreported,
                      },
                    ]}
                  />
                )}
              </Panel>
            </div>
          </div>

          <Panel
            title="Where businesses stand now"
            action={
              <Link href="/console/verification" className={link}>
                Open the verification queue
              </Link>
            }
          >
            <BarList
              rows={ORDER.flatMap((status) => {
                const row = r.businesses.byStatus.find(
                  (one) => one.status === status,
                );
                return row
                  ? [
                      {
                        label: statusWord(status),
                        text: count(row.count),
                        value: row.count,
                      },
                    ]
                  : [];
              })}
            />
            <p className="type-help">
              In these days,{" "}
              {plural(
                r.businesses.submitted,
                "application was",
                "applications were",
              )}{" "}
              sent and {plural(r.businesses.decided, "was", "were")} decided.
            </p>
          </Panel>
        </div>
      )}
    </section>
  );
}
