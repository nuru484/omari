"use client";

import {
  EXCEPTION_KINDS,
  type ExceptionKind,
  type ExceptionQueueRow,
  issueWords,
  localPhone,
  Money,
  resolutionWord,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useId, useState } from "react";

import { ListState } from "@/components/business/shared";
import { NativeSelect } from "@/components/catalogue/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useConsoleMeQuery,
  useExceptionCaseQuery,
  useExceptionQueueQuery,
  useRefundExceptionMutation,
  useResolveExceptionMutation,
} from "@/redux/console-api";

import { age, Pager, ReasonDialog, when } from "./shared";

const cedis = (pesewas: null | string | undefined) =>
  pesewas && /^\d+$/.test(pesewas) ? Money.format(Money.fromWire(pesewas)) : "";

/** The operator's own words for a kind: shorter than the merchant's, and exact. */
const KIND_WORDS: Record<ExceptionKind, string> = {
  AMOUNT_MISMATCH: "Amount differs",
  DUPLICATE_PAYMENT: "Paid twice",
  LATE_SUCCESS: "Paid late",
  ORPHAN_PROVIDER_TXN: "Provider payment with no attempt",
  PROVIDER_REVERSAL: "Reversed by the provider",
  SETTLEMENT_MISMATCH: "Payout short, missing or late",
  UNRESOLVED_PENDING: "Unanswered too long",
};

const ownerWord = (row: Pick<ExceptionQueueRow, "owner">) =>
  row.owner === "MERCHANT" ? "The business decides" : "Omari";

/**
 * UI-SPEC 4.4 item 159: payments a person must put right, across every
 * business, by kind, age and whose it is to act. Open ones lead with the
 * one that has waited longest.
 */
export function ExceptionQueue() {
  const id = useId();
  const [status, setStatus] = useState("OPEN");
  const [kind, setKind] = useState("");
  const [owner, setOwner] = useState("");
  const [after, setAfter] = useState<string>();
  const queue = useExceptionQueueQuery({
    status,
    ...(kind ? { kind } : {}),
    ...(owner ? { owner } : {}),
    ...(after ? { after } : {}),
  });
  const rows = queue.data?.queue ?? [];
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    setAfter(undefined);
  };
  const filter = (
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    options: [string, string][],
  ) => (
    <Field>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <NativeSelect
        id={`${id}-${key}`}
        value={value}
        onChange={(event) => {
          pick(set)(event.target.value);
        }}
      >
        {options.map(([option, words]) => (
          <option key={option} value={option}>
            {words}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
  const open = status === "OPEN";
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title">Exceptions</h1>
        <p className="type-help max-w-prose">
          Payments that did not end the way a payment should. Money that moved
          is never completed by itself and never dropped: a person decides.
          {open && rows[0] && !after
            ? ` The oldest here has waited ${age(rows[0].since)}.`
            : ""}
        </p>
      </div>
      <div className="grid gap-3 sm:max-w-3xl sm:grid-cols-3">
        {filter("status", "Show", status, setStatus, [
          ["OPEN", "Open"],
          ["RESOLVED", "Closed"],
        ])}
        {filter("kind", "Kind", kind, setKind, [
          ["", "Every kind"],
          ...EXCEPTION_KINDS.map((one): [string, string] => [
            one,
            KIND_WORDS[one],
          ]),
        ])}
        {filter("owner", "Whose to act", owner, setOwner, [
          ["", "Anyone's"],
          ["OPERATOR", "Omari"],
          ["MERCHANT", "The business"],
        ])}
      </div>
      <ListState
        error={queue.error}
        loading={queue.isLoading}
        onRetry={() => void queue.refetch()}
        empty={
          queue.data && rows.length === 0
            ? open
              ? "Nothing is waiting here."
              : "Nothing closed matches."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="grid gap-1 border-b pb-3">
                <Link
                  href={`/console/exceptions/${row.businessId}/${row.id}`}
                  className="type-body w-fit font-semibold underline underline-offset-4"
                >
                  {KIND_WORDS[row.kind]}
                </Link>
                <p className="type-body [overflow-wrap:anywhere]">
                  {row.businessName}
                </p>
                <p className="type-help">
                  {[
                    cedis(row.amount),
                    open ? `Waiting ${age(row.since)}` : when(row.since),
                    ownerWord(row),
                  ]
                    .filter(Boolean)
                    .join(". ")}
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead>Kind</TableHead>
                <TableHead className="w-2/5">Business</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>{open ? "Waiting" : "Raised"}</TableHead>
                <TableHead>Whose to act</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-normal">
                    <Link
                      href={`/console/exceptions/${row.businessId}/${row.id}`}
                      className="font-semibold underline underline-offset-4"
                    >
                      {KIND_WORDS[row.kind]}
                    </Link>
                  </TableCell>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={row.businessName}
                      className="line-clamp-2 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {row.businessName}
                    </span>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {cedis(row.amount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {open ? age(row.since) : when(row.since)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {ownerWord(row)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={after}
        busy={queue.isFetching}
        next={queue.data?.next}
        onPage={setAfter}
        words={{ first: "Back to the first", more: "More" }}
      />
    </section>
  );
}

/** A label above its value: stacked on a phone, side by side where there is room. */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 min-[480px]:grid-cols-[12rem_minmax(0,1fr)] min-[480px]:gap-3">
      <dt className="type-help">{label}</dt>
      <dd className="type-body [overflow-wrap:anywhere]">{value || "None"}</dd>
    </div>
  );
}

const DETAIL_WORDS: Record<string, string> = {
  amount: "Amount",
  asked: "Asked of the customer",
  confirmed: "Provider says was paid",
  due: "Due to the wallet",
  expected: "Payout expected",
  paid: "Payout received",
};

type Asking = "none" | "refund" | "settled" | undefined;

/**
 * UI-SPEC 4.4 item 160: one exception with its evidence, and its
 * resolution with a reason. The payer's number is whole here, so opening
 * the case is written where the business can see it.
 */
export function ExceptionCase() {
  const { businessId, id } = useParams<{ businessId: string; id: string }>();
  const found = useExceptionCaseQuery({ businessId, id });
  const me = useConsoleMeQuery();
  const [resolve] = useResolveExceptionMutation();
  const [refund] = useRefundExceptionMutation();
  const [asking, setAsking] = useState<Asking>();
  const item = found.data;
  const attempt = item?.attempt;
  const open = item?.status === "OPEN";
  const mayRefund =
    me.data?.operator.permissions.includes("refund.initiate") === true;
  const refundable =
    open && attempt?.status === "SUCCEEDED" && item.refunds.length === 0;
  const close = () => {
    setAsking(undefined);
  };
  const amounts = item
    ? Object.entries(DETAIL_WORDS).flatMap(([key, label]) => {
        const value = item.detail[key];
        return typeof value === "string" && /^\d+$/.test(value)
          ? [[label, cedis(value)] as const]
          : [];
      })
    : [];

  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href="/console/exceptions"
          className="type-help w-fit hover:underline"
        >
          Back to exceptions
        </Link>
        <h1 className="type-page-title">
          {item ? KIND_WORDS[item.kind] : "Exception"}
        </h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {item ? (
        <>
          <div className="grid max-w-prose gap-2">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {item.businessName}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {open ? (
                <Badge variant="warning">Open, {age(item.since)}</Badge>
              ) : (
                <Badge variant="secondary">Closed</Badge>
              )}
              <span className="type-help">{ownerWord(item)}</span>
            </div>
            <p className="type-help">
              What the business reads: {issueWords(item.kind).means}
            </p>
          </div>

          <div className="grid gap-2">
            <h2 className="type-section-title">What was found</h2>
            <dl className="grid max-w-2xl gap-2">
              <Fact label="Raised" value={when(item.since)} />
              {amounts.map(([label, value]) => (
                <Fact key={label} label={label} value={value} />
              ))}
              {item.detail.missing === true ? (
                <Fact label="Payout" value="None has come for this payment" />
              ) : null}
              {typeof item.detail.reference === "string" ? (
                <Fact
                  label="Provider's reference"
                  value={item.detail.reference}
                />
              ) : null}
              {typeof item.detail.batch === "string" ? (
                <Fact label="Payout" value={item.detail.batch} />
              ) : null}
            </dl>
          </div>

          {attempt ? (
            <div className="grid gap-2">
              <h2 className="type-section-title">The payment</h2>
              <dl className="grid max-w-2xl gap-2">
                <Fact label="Amount" value={cedis(attempt.amount)} />
                <Fact label="Status" value={attempt.status} />
                <Fact
                  label="Paid by"
                  value={`${localPhone(attempt.payer)}, ${attempt.network}`}
                />
                <Fact label="Channel" value={attempt.channel} />
                <Fact label="Started" value={when(attempt.initiatedAt)} />
                <Fact
                  label="Confirmed"
                  value={
                    attempt.confirmedAt
                      ? `${when(attempt.confirmedAt)}, by ${attempt.confirmedVia ?? "unknown"}`
                      : "Not confirmed"
                  }
                />
                <Fact
                  label="Fees"
                  value={`Provider ${cedis(attempt.providerFee) || "unknown"}, Omari ${cedis(attempt.platformFee)}`}
                />
                <Fact label="Net to the wallet" value={cedis(attempt.net)} />
                <Fact label="Payout" value={attempt.settlementStatus} />
                <Fact label="Our reference" value={attempt.reference} />
                <Fact
                  label="Provider's reference"
                  value={attempt.providerReference ?? ""}
                />
              </dl>
            </div>
          ) : null}

          {item.sale ? (
            <div className="grid gap-2">
              <h2 className="type-section-title">The sale</h2>
              <dl className="grid max-w-2xl gap-2">
                <Fact label="Number" value={item.sale.number} />
                <Fact label="Status" value={item.sale.status} />
                <Fact label="Total" value={cedis(item.sale.total)} />
              </dl>
            </div>
          ) : null}

          {item.refunds.length > 0 ? (
            <div className="grid gap-2">
              <h2 className="type-section-title">Refunds</h2>
              <ul className="grid max-w-2xl gap-2">
                {item.refunds.map((one) => (
                  <li
                    key={one.at}
                    className="type-body [overflow-wrap:anywhere]"
                  >
                    {cedis(one.amount)},{" "}
                    {one.method === "PROVIDER"
                      ? "through the provider"
                      : one.method === "MOMO"
                        ? "by the business, from its own wallet"
                        : "by the business, in cash"}
                    , {when(one.at)}
                    {one.providerReference ? `. ${one.providerReference}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="grid gap-3">
            <h2 className="type-section-title">Resolution</h2>
            {!open ? (
              <dl className="grid max-w-2xl gap-2">
                <Fact
                  label="Closed as"
                  value={resolutionWord(item.resolution ?? "")}
                />
                <Fact label="When" value={when(item.resolvedAt)} />
                <Fact label="Reason" value={item.note ?? ""} />
              </dl>
            ) : item.owner === "MERCHANT" ? (
              <p className="type-body max-w-prose">
                A late payment is the business&apos;s to decide: take it for the
                sale, or give it back.
                {mayRefund && refundable
                  ? " If they cannot, the money can go back through the provider."
                  : ""}
              </p>
            ) : (
              <p className="type-help max-w-prose">
                Close it once it is put right, with the reason. The reason is
                kept in the audit trail, where the business sees it.
              </p>
            )}
            {open ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {item.owner === "OPERATOR" ? (
                  <>
                    <Button
                      onClick={() => {
                        setAsking("settled");
                      }}
                    >
                      Settled with the provider
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setAsking("none");
                      }}
                    >
                      Nothing to put right
                    </Button>
                  </>
                ) : null}
                {mayRefund && refundable ? (
                  <Button
                    variant="outline"
                    className="text-destructive"
                    onClick={() => {
                      setAsking("refund");
                    }}
                  >
                    Refund through the provider
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {asking === "settled" || asking === "none" ? (
            <ReasonDialog
              title={
                asking === "settled"
                  ? "Close as settled with the provider?"
                  : "Close as nothing to put right?"
              }
              confirmLabel="Close the exception"
              onClose={close}
              onConfirm={async (reason) =>
                (
                  await resolve({
                    businessId,
                    id,
                    reason,
                    resolution:
                      asking === "settled"
                        ? "SETTLED_WITH_PROVIDER"
                        : "NO_ACTION_NEEDED",
                  })
                ).error
              }
            >
              {asking === "settled" && item.kind === "SETTLEMENT_MISMATCH"
                ? "The payment is marked paid out, as of now. Do this only once the provider has confirmed the money reached the wallet. The business sees the reason you give."
                : "The exception closes and cannot be opened again. The business sees the reason you give."}
            </ReasonDialog>
          ) : null}
          {asking === "refund" ? (
            <ReasonDialog
              title={`Send ${cedis(typeof item.detail.confirmed === "string" ? item.detail.confirmed : attempt?.amount)} back to the customer?`}
              confirmLabel="Send the refund"
              destructive
              onClose={close}
              onConfirm={async (reason) =>
                (await refund({ businessId, id, reason })).error
              }
            >
              The provider sends the money back to the number that paid, and the
              exception closes. It cannot be undone. The business sees the
              reason you give.
            </ReasonDialog>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
