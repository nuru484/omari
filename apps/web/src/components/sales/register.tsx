"use client";

import { ButtonLink } from "@/components/ui/button";
import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  flagWord,
  type MembershipView,
  methodWord,
  type SaleRow,
  type SaleStatus,
  TENDER_METHODS,
  type TenderMethod,
} from "@omari/core";
import Link from "next/link";
import { PeriodChip } from "@/components/ui/period-chip";
import { shiftPeriod } from "@/lib/day";
import { useSearchParams } from "next/navigation";
import { useId, useState } from "react";

import { ListState, Pager, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { SelectField } from "@/components/ui/select-field";
import { BranchSelect, useBranch } from "@/components/stock/shared";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSalesQuery, useSaleSummaryQuery } from "@/redux/sales-api";

const STATUS_WORDS: Record<SaleStatus, string> = {
  AWAITING_PAYMENT: "Awaiting payment",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  EXPIRED: "Expired",
};
export const statusWord = (status: SaleStatus): string => STATUS_WORDS[status];

/** Ghana keeps one time all year, the world's own: today there is today in UTC. */
const today = () => new Date().toISOString().slice(0, 10);

/** How a sale was paid, in words: "Cash, Credit". */
export const methodsLine = (methods: readonly TenderMethod[]) =>
  methods.length === 0 ? "Nothing to pay" : methods.map(methodWord).join(", ");

/** The day's figures above the register. */
function Summary({
  branchId,
  businessId,
  date,
}: {
  branchId: string;
  businessId: string;
  date: string;
}) {
  const found = useSaleSummaryQuery({
    businessId,
    date,
    ...(branchId ? { branchId } : {}),
  });
  const day = found.data;
  if (!day) return null;
  // Each says what it is under it: a shopkeeper should never have to guess.
  const figures = [
    ["Sales count", String(day.sales), "How many sales were made"],
    ["Total sold", money(day.total), "What they come to, credit included"],
    [
      "Price reductions",
      money(day.discount),
      "Taken off prices for customers, already out of the total",
    ],
    [
      "Goods returned",
      money(day.returned.amount),
      "Worth of what customers brought back",
    ],
    [
      "Sales to check",
      String(day.flagged),
      "Something unusual, such as more sold than was in stock",
    ],
  ] as const;
  return (
    <section aria-label="The day in figures" className="grid gap-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-y py-3 @3xl/main:grid-cols-5">
        {figures.map(([label, value, means]) => (
          <div key={label} className="flex min-w-0 flex-col">
            <dt className="type-body">{label}</dt>
            <dd className="type-section-title [overflow-wrap:anywhere]">
              {value}
            </dd>
            <dd className="type-help">{means}</dd>
          </div>
        ))}
      </dl>
      {day.byMethod.length > 0 ? (
        <ul className="grid gap-1">
          {day.byMethod.map((paid) => (
            <li
              key={paid.method}
              className="type-body flex flex-wrap justify-between gap-x-4"
            >
              <span>
                {methodWord(paid.method)}, {paid.sales}{" "}
                {paid.sales === 1 ? "sale" : "sales"}
              </span>
              <span className="font-semibold">{money(paid.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * UI-SPEC 4.3 items 112 and 117: the register of sales, a day at a time,
 * with the day's figures above it. A seller sees their own sales; a
 * manager sees the branch's.
 *
 * ponytail: filters by staff, and the day split per staff, join with
 * reports (build plan 7.3).
 */
export function SalesRegister({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/sales`;
  const [picked, setPicked] = useState("");
  const { name, open } = useBranch(me, picked);
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<"" | TenderMethod>("");
  // "Sales to check" on Needs attention opens the register already narrowed.
  const asked = useSearchParams().get("flagged") === "1";
  const [flagged, setFlagged] = useState(asked);
  const [needsDetails, setNeedsDetails] = useState(false);
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useSalesQuery({
    businessId,
    ...(picked ? { branchId: picked } : {}),
    ...(date ? { date } : {}),
    ...(method ? { method } : {}),
    ...(flagged ? { flagged: "1" as const } : {}),
    ...(needsDetails ? { needsDetails: "1" as const } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.sales ?? [];
  const first = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setAfter(undefined);
    };
  };
  const flags = (row: SaleRow) =>
    row.flags.length > 0 ? row.flags.map(flagWord).join(". ") : null;

  const yesterday = shiftPeriod(
    { from: today(), to: today() },
    -1,
    today(),
  ).from;

  return (
    <>
      <PeriodChip
        single
        max={today()}
        value={{ from: date, to: date }}
        presets={[
          { from: today(), label: "Today", to: today() },
          { from: yesterday, label: "Yesterday", to: yesterday },
          { from: "", label: "Every day", to: "" },
        ]}
        onChange={(next) => {
          first(setDate)(next.from);
        }}
      />
      <section className="grid gap-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="sr-only">Sales</h1>
            {can(me, "sale.create") ? (
              <ButtonLink href={`${base}/new`}>New sale</ButtonLink>
            ) : null}
          </div>
          <p className="type-help max-w-prose">
            Every sale, newest first. One still on a phone with no internet
            appears once that phone syncs.
          </p>
        </div>
        <div className="list-filters grid gap-3">
          <BranchSelect
            all
            open={open}
            value={picked}
            onChange={first(setPicked)}
          />
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-method`}>Paid by</FieldLabel>
            <SelectField
              id={`${id}-method`}
              value={method}
              onChange={(next) => {
                first(setMethod)(next as "" | TenderMethod);
              }}
            >
              <option value="">Any way</option>
              {TENDER_METHODS.map((option) => (
                <option key={option} value={option}>
                  {methodWord(option)}
                </option>
              ))}
            </SelectField>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="type-body flex min-h-11 items-center gap-2">
            <Checkbox
              checked={flagged}
              onCheckedChange={(checked) => {
                first(setFlagged)(checked);
              }}
            />
            Only sales to check
          </label>
          <label className="type-body flex min-h-11 items-center gap-2">
            <Checkbox
              checked={needsDetails}
              onCheckedChange={(checked) => {
                first(setNeedsDetails)(checked);
              }}
            />
            Only quick sales with no products yet
          </label>
        </div>
        {date ? (
          <Summary branchId={picked} businessId={businessId} date={date} />
        ) : null}
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          empty={
            found.data && rows.length === 0
              ? date === today() && !method && !flagged && !needsDetails
                ? "No sales yet today."
                : "No sales match."
              : undefined
          }
          skeleton={<PageBody of="sales" />}
        />
        {rows.length > 0 ? (
          <>
            <ul className="grid gap-3 @[50rem]/main:hidden">
              {rows.map((row) => (
                <li key={row.id} className="list-line grid gap-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      href={`${base}/${row.id}`}
                      className="type-identifier min-w-0 underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                    >
                      {row.number}
                    </Link>
                    <span className="type-body flex-none font-semibold">
                      {money(row.total)}
                    </span>
                  </div>
                  <p className="type-help [overflow-wrap:anywhere]">
                    {when(row.occurredAt)}, {methodsLine(row.methods)}
                    {row.byCustomer
                      ? ", by Shop QR"
                      : row.seller
                        ? `, by ${row.seller}`
                        : ""}{" "}
                    at {name(row.branchId)}
                    {row.customer ? `, for ${row.customer}` : ""}
                  </p>
                  {row.status !== "COMPLETED" ||
                  row.flags.length > 0 ||
                  row.needsDetails ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {row.needsDetails ? (
                        <Badge variant="info">Needs details</Badge>
                      ) : null}
                      {row.status !== "COMPLETED" ? (
                        <Badge variant="secondary">
                          {STATUS_WORDS[row.status]}
                        </Badge>
                      ) : null}
                      {row.flags.length > 0 ? (
                        <Badge variant="warning">Needs a look</Badge>
                      ) : null}
                    </div>
                  ) : null}
                  {flags(row) ? (
                    <p className="type-help [overflow-wrap:anywhere]">
                      {flags(row)}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <Table className="hidden @[50rem]/main:table">
              <TableHeader>
                <TableRow>
                  <TableHead>Sale</TableHead>
                  <TableHead>When</TableHead>
                  <TableHead>Sold by</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Paid by</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={`${base}/${row.id}`}
                        className="type-identifier underline-offset-4 hover:underline"
                      >
                        {row.number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {when(row.occurredAt)}
                    </TableCell>
                    <TableCell className="max-w-40 whitespace-normal [overflow-wrap:anywhere]">
                      {row.byCustomer
                        ? "Customer, by Shop QR"
                        : (row.seller ?? "")}
                      <span className="type-help block">
                        {name(row.branchId)}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal [overflow-wrap:anywhere]">
                      {row.customer ?? ""}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {methodsLine(row.methods)}
                    </TableCell>
                    <TableCell className="text-right font-semibold whitespace-nowrap">
                      {money(row.total)}
                    </TableCell>
                    <TableCell className="max-w-56 whitespace-normal">
                      {row.flags.length > 0 ? (
                        <>
                          <Badge variant="warning">Needs a look</Badge>
                          <span className="type-help mt-1 block [overflow-wrap:anywhere]">
                            {flags(row)}
                          </span>
                        </>
                      ) : row.needsDetails ? (
                        <Badge variant="info">Needs details</Badge>
                      ) : (
                        STATUS_WORDS[row.status]
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        ) : null}
        <Pager
          shown={rows.length}
          after={after}
          busy={found.isFetching}
          next={found.data?.next}
          words={{ first: "Back to the newest", more: "Older sales" }}
          onPage={setAfter}
        />
      </section>
    </>
  );
}
