"use client";

import type { InvoiceRow, MembershipView } from "@omari/core";
import Link from "next/link";
import { useState } from "react";

import { ListState, Pager } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { PageBody } from "@/components/page-skeletons";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebounced } from "@/hooks/use-debounced";
import { usePageSize } from "@/hooks/use-page-size";
import { dayWord } from "@/lib/day";
import { useInvoicesQuery } from "@/redux/invoices-api";

import { StateBadge } from "./shared";

const SHOWN = [
  ["", "All"],
  ["DRAFT", "Drafts"],
  ["OPEN", "To be paid"],
  ["OVERDUE", "Past their date"],
  ["PAID", "Paid"],
] as const;
type Show = (typeof SHOWN)[number][0];

/** What the business has asked its customers to pay. */
export function Invoices({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/invoices`;
  const [show, setShow] = useState<Show>("");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useInvoicesQuery({
    businessId,
    kind: "INVOICE",
    ...(show ? { show } : {}),
    ...(search ? { search } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.invoices ?? [];
  const owed = found.data?.owed;
  const name = (row: InvoiceRow) => row.number ?? "Draft invoice";
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Customer invoices</h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          An invoice asks a customer to pay. Nothing leaves your stock and
          nobody owes you until it is paid.
        </p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`${base}/new`}>New invoice</ButtonLink>
        </div>
      </div>
      {owed ? (
        <dl className="figure-row grid-cols-2 @3xl:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="type-help">
              Waiting to be paid, {owed.count}{" "}
              {owed.count === 1 ? "invoice" : "invoices"}
            </dt>
            <dd className="mt-auto text-xl font-medium tabular-nums [overflow-wrap:anywhere] sm:text-2xl">
              {money(owed.total)}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="type-help">
              Past their date, {owed.lateCount}{" "}
              {owed.lateCount === 1 ? "invoice" : "invoices"}
            </dt>
            <dd
              className={`mt-auto text-xl font-medium tabular-nums [overflow-wrap:anywhere] sm:text-2xl ${owed.lateCount > 0 ? "text-destructive" : ""}`}
            >
              {money(owed.late)}
            </dd>
          </div>
        </dl>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Find one"
          placeholder="Customer or number"
          className="min-w-0 flex-1 basis-56 sm:max-w-sm"
          maxLength={120}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setAfter(undefined);
          }}
        />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {SHOWN.map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={show === value ? "secondary" : "ghost"}
              aria-pressed={show === value}
              onClick={() => {
                setShow(value);
                setAfter(undefined);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? search || show
              ? "Nothing matches."
              : "No invoice yet. Send one to a customer with what they want to buy and what it costs."
            : undefined
        }
        skeleton={<PageBody of="invoices" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-1.5">
                <div className="flex items-start justify-between gap-3">
                  <Link
                    href={`${base}/${row.id}`}
                    className="type-body line-clamp-2 min-w-0 font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline"
                  >
                    {row.customer}
                  </Link>
                  <StateBadge state={row.state} />
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="type-help">
                    {name(row)}, due {dayWord(row.dueOn)}
                  </span>
                  <span className="type-body flex-none font-semibold tabular-nums">
                    {money(row.total)}
                  </span>
                </div>
                {row.left !== "0" && row.left !== row.total ? (
                  <p className="type-help">{money(row.left)} left to pay</p>
                ) : null}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Left to pay</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`${base}/${row.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {name(row)}
                    </Link>
                  </TableCell>
                  <TableCell className="w-[34%] max-w-0 whitespace-normal">
                    <span
                      className="line-clamp-2 [overflow-wrap:anywhere]"
                      title={row.customer}
                    >
                      {row.customer}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.issuedOn ? dayWord(row.issuedOn) : ""}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {dayWord(row.dueOn)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">
                    {money(row.total)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">
                    {row.left === "0" ? "" : money(row.left)}
                  </TableCell>
                  <TableCell>
                    <StateBadge state={row.state} />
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
        words={{ first: "Back to the newest", more: "Older" }}
        onPage={setAfter}
      />
    </section>
  );
}
