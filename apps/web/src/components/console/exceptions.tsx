"use client";

import { usePageSize } from "@/hooks/use-page-size";
import { TriangleAlert } from "lucide-react";
import {
  EXCEPTION_KINDS,
  type ExceptionKind,
  type ExceptionQueueRow,
  issueWords,
  localPhone,
  Money,
  resolutionWord,
} from "@omari/core";
import { RecordSkeleton, TableSkeleton } from "@/components/skeletons";
import {
  BackTo,
  FactList,
  Part,
  RecordPage,
} from "@/components/business/detail";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useId, useState } from "react";

import { ListState } from "@/components/business/shared";
import { SelectField } from "@/components/ui/select-field";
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
  const limit = usePageSize();
  const queue = useExceptionQueueQuery({
    status,
    ...(kind ? { kind } : {}),
    ...(owner ? { owner } : {}),
    ...(after ? { after } : {}),
    limit,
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
      <SelectField
        id={`${id}-${key}`}
        value={value}
        onChange={(next) => {
          pick(set)(next);
        }}
      >
        {options.map(([option, words]) => (
          <option key={option} value={option}>
            {words}
          </option>
        ))}
      </SelectField>
    </Field>
  );
  const open = status === "OPEN";
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Exceptions</h1>
        <p className="type-help max-w-prose">
          Payments that did not end the way a payment should. Money that moved
          is never completed by itself and never dropped: a person decides.
          {open && rows[0] && !after
            ? ` The oldest here has waited ${age(rows[0].since)}.`
            : ""}
        </p>
      </div>
      <div className="list-filters grid gap-3">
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
        skeleton={
          <TableSkeleton
            columns={["Kind", "Business", "Amount", "Waiting", "Whose to act"]}
            right={["Amount"]}
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-1">
                <Link
                  href={`/console/exceptions/${row.businessId}/${row.id}`}
                  className="type-body w-fit font-medium underline-offset-4 hover:underline"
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
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {KIND_WORDS[row.kind]}
                    </Link>
                  </TableCell>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={row.businessName}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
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
        shown={rows.length}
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
      <BackTo href="/console/exceptions">Back to exceptions</BackTo>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<RecordSkeleton facts={5} parts={3} />}
      />
      {item ? (
        <RecordPage
          icon={TriangleAlert}
          title={KIND_WORDS[item.kind]}
          subtitle={item.businessName}
          badge={
            open ? (
              <Badge variant="warning">Open, {age(item.since)}</Badge>
            ) : (
              <Badge variant="secondary">Closed</Badge>
            )
          }
          facts={[
            ["Whose to act", ownerWord(item)],
            ["Raised", when(item.since)],
            ...amounts,
            [
              "Payout",
              item.detail.missing === true
                ? "None has come"
                : typeof item.detail.batch === "string"
                  ? item.detail.batch
                  : null,
            ],
            [
              "Provider's reference",
              typeof item.detail.reference === "string"
                ? item.detail.reference
                : null,
            ],
          ]}
          note={<>What the business reads: {issueWords(item.kind).means}</>}
        >
          {attempt ? (
            <Part title="The payment">
              <FactList
                rows={[
                  ["Amount", cedis(attempt.amount)],
                  ["Status", attempt.status],
                  [
                    "Paid by",
                    `${localPhone(attempt.payer)}, ${attempt.network}`,
                  ],
                  ["Channel", attempt.channel],
                  ["Started", when(attempt.initiatedAt)],
                  [
                    "Confirmed",
                    attempt.confirmedAt
                      ? `${when(attempt.confirmedAt)}, by ${attempt.confirmedVia ?? "unknown"}`
                      : "Not confirmed",
                  ],
                  [
                    "Fees",
                    `Provider ${cedis(attempt.providerFee) || "unknown"}, Omari ${cedis(attempt.platformFee)}`,
                  ],
                  ["Net to the wallet", cedis(attempt.net)],
                  ["Payout", attempt.settlementStatus],
                  ["Our reference", attempt.reference],
                  ["Provider's reference", attempt.providerReference ?? ""],
                ]}
              />
            </Part>
          ) : null}

          {item.sale ? (
            <Part title="The sale">
              <FactList
                rows={[
                  ["Number", item.sale.number],
                  ["Status", item.sale.status],
                  ["Total", cedis(item.sale.total)],
                ]}
              />
            </Part>
          ) : null}

          {item.refunds.length > 0 ? (
            <Part title="Refunds">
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
            </Part>
          ) : null}

          <Part title="Resolution">
            {!open ? (
              <FactList
                rows={[
                  ["Closed as", resolutionWord(item.resolution ?? "")],
                  ["When", when(item.resolvedAt)],
                  ["Reason", item.note ?? ""],
                ]}
              />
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
                    variant="destructive-outline"
                    onClick={() => {
                      setAsking("refund");
                    }}
                  >
                    Refund through the provider
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Part>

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
        </RecordPage>
      ) : null}
    </section>
  );
}
