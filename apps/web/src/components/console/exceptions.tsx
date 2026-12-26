"use client";

import { usePageSize } from "@/hooks/use-page-size";
import {
  Banknote,
  CircleHelp,
  Clock,
  Copy,
  Hourglass,
  type LucideIcon,
  Scale,
  Undo2,
} from "lucide-react";
import {
  EXCEPTION_KINDS,
  type ExceptionCaseView,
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
  FigureRow,
  Part,
  RecordPage,
} from "@/components/business/detail";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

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

import { cn } from "@/lib/utils";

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
          <ul className="grid gap-3 @[50rem]/main:hidden">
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
          <Table className="hidden @[50rem]/main:table">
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

/** What the payment of an exception went through, in plain words. */
const ATTEMPT_WORDS: Record<
  string,
  { tone: "destructive" | "secondary" | "success" | "warning"; word: string }
> = {
  CREATED: { tone: "secondary", word: "Not sent yet" },
  FAILED: { tone: "destructive", word: "Failed" },
  PENDING: { tone: "warning", word: "No answer yet" },
  REVERSED: { tone: "destructive", word: "Taken back" },
  SUCCEEDED: { tone: "success", word: "Paid" },
  UNKNOWN: { tone: "warning", word: "Outcome not known" },
};
const CHANNEL_WORDS: Record<string, string> = {
  LINK: "Payment link",
  QR_DYNAMIC: "The sale's QR code",
  QR_STATIC: "The shop's own QR code",
  USSD: "USSD",
};
const CONFIRMED_WORDS: Record<string, string> = {
  EVENT: "The provider told Omari",
  RECONCILIATION: "Found when the books were compared",
  STATUS_QUERY: "Omari asked the provider",
};
const PAYOUT_WORDS: Record<string, string> = {
  MISMATCH: "Short or late",
  SETTLED: "Paid out",
  UNSETTLED: "Not paid out yet",
};
const SALE_WORDS: Record<string, string> = {
  AWAITING_PAYMENT: "Waiting to be paid",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  EXPIRED: "Ran out of time",
};

const pesewas = (value: unknown): bigint | null =>
  typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : null;
const say = (amount: bigint | null | undefined) =>
  amount === null || amount === undefined ? "" : Money.format(Money.of(amount));

type Figures = Parameters<typeof FigureRow>[0]["items"];

/**
 * What an exception comes to: what happened in a sentence, the figures that
 * show it, and what to do next. One for each kind, because each is put
 * right in its own way.
 */
function read(item: ExceptionCaseView): {
  figures: Figures;
  happened: string;
  icon: LucideIcon;
  next: string;
} {
  const { attempt, detail } = item;
  const paid = pesewas(attempt?.amount) ?? pesewas(item.amount);
  const [asked, confirmed] = [
    pesewas(detail.asked) ?? pesewas(attempt?.amount),
    pesewas(detail.confirmed),
  ];
  const money = say(paid) || "an amount";
  const plain: Figures = [
    { label: "Customer paid", value: say(paid) || "Not known" },
    ...(pesewas(attempt?.net) === null
      ? []
      : [{ label: "Due to the wallet", value: say(pesewas(attempt?.net)) }]),
  ];
  switch (item.kind) {
    case "AMOUNT_MISMATCH": {
      const gap =
        asked !== null && confirmed !== null ? confirmed - asked : null;
      return {
        figures: [
          { label: "Asked for", value: say(asked) || "Not known" },
          { label: "Provider says", value: say(confirmed) || "Not known" },
          ...(gap === null
            ? []
            : [
                {
                  label: gap < 0n ? "Short by" : "Over by",
                  tone: "bad" as const,
                  value: say(gap < 0n ? -gap : gap),
                },
              ]),
        ],
        happened: `The customer was asked for ${say(asked)}, and the provider says ${say(confirmed)} was paid.${item.sale?.status === "COMPLETED" ? "" : " The sale was not completed."}`,
        icon: Scale,
        next: "Look the payment up at the provider. Send it back to the customer, or settle the difference with the provider, then close this.",
      };
    }
    case "DUPLICATE_PAYMENT":
      return {
        figures: plain,
        happened: `The customer paid ${money} for a sale that was already paid.`,
        icon: Copy,
        next: "Send this second payment back to the customer through the provider.",
      };
    case "LATE_SUCCESS":
      return {
        figures: plain,
        happened: `The customer approved ${money} after the sale had run out of time. The money came in, and the sale was not completed.`,
        icon: Clock,
        next: "The business decides: take the money for the sale, or give it back. Step in only when they cannot.",
      };
    case "ORPHAN_PROVIDER_TXN":
      return {
        figures: plain,
        happened: `The provider lists a payment of ${money} to this business that Omari never started.`,
        icon: CircleHelp,
        next: "Look it up at the provider by the reference below and find out whose it is.",
      };
    case "PROVIDER_REVERSAL":
      return {
        figures: plain,
        happened: `The provider confirmed ${money}, then took it back. The sale no longer counts as paid by mobile money.`,
        icon: Undo2,
        next: "Ask the provider why it was taken back, and tell the business. Close this once it is settled.",
      };
    case "SETTLEMENT_MISMATCH": {
      const [expected, received] = [
        pesewas(detail.expected) ??
          pesewas(detail.due) ??
          pesewas(attempt?.net),
        pesewas(detail.paid),
      ];
      const short =
        expected !== null && received !== null ? expected - received : null;
      const missing = detail.missing === true || received === null;
      return {
        figures: [
          {
            label: "Whole payout expected",
            value: say(expected) || "Not known",
          },
          {
            label: "Payout received",
            tone: missing ? "bad" : "plain",
            value: missing ? "None yet" : say(received),
          },
          ...(short === null || short === 0n
            ? []
            : [
                {
                  label: short > 0n ? "Short by" : "Over by",
                  tone: "bad" as const,
                  value: say(short > 0n ? short : -short),
                },
              ]),
        ],
        happened: missing
          ? "The customer paid and the sale stands, but the payout to the business's wallet has not come."
          : `The provider paid out ${say(received)} where ${say(expected)} was expected.`,
        icon: Banknote,
        next: "Ask the provider about the payout. Close this as settled once the money has reached the wallet.",
      };
    }
    case "UNRESOLVED_PENDING":
      return {
        figures: [{ label: "Customer was asked for", value: money }],
        happened:
          "The provider has not said whether this payment went through, and it has waited too long.",
        icon: Hourglass,
        next: "Look it up at the provider. If it was paid, the next reconciliation completes it. If it was not, close this as nothing to put right.",
      };
  }
}

/** What happened, in order, down to how it ended. */
function Timeline({ item }: { item: ExceptionCaseView }) {
  const { attempt } = item;
  const events = [
    ...(attempt
      ? [
          {
            at: attempt.initiatedAt,
            detail: CHANNEL_WORDS[attempt.channel] ?? attempt.channel,
            title: "The customer was asked to pay",
          },
        ]
      : []),
    ...(attempt?.confirmedAt
      ? [
          {
            at: attempt.confirmedAt,
            detail: CONFIRMED_WORDS[attempt.confirmedVia ?? ""] ?? null,
            title: "The payment was confirmed",
          },
        ]
      : []),
    { at: item.since, detail: KIND_WORDS[item.kind], title: "Raised" },
    ...item.refunds.map((one) => ({
      at: one.at,
      detail:
        one.method === "PROVIDER"
          ? "Through the provider"
          : one.method === "MOMO"
            ? "By the business, from its own wallet"
            : "By the business, in cash",
      title: `${cedis(one.amount)} was given back`,
    })),
    ...(item.resolvedAt
      ? [
          {
            at: item.resolvedAt,
            detail: item.note,
            title: `Closed: ${resolutionWord(item.resolution ?? "").toLowerCase()}`,
          },
        ]
      : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <ol className="grid">
      {events.map((event, at) => (
        <li
          key={`${event.at}${event.title}`}
          className="relative grid grid-cols-[0.625rem_minmax(0,1fr)] gap-x-4 pb-5 last:pb-0"
        >
          {at < events.length - 1 ? (
            <span
              aria-hidden
              className="absolute top-3 bottom-[-0.375rem] left-[0.28125rem] w-px bg-border-strong"
            />
          ) : null}
          <span
            aria-hidden
            className={cn(
              "relative mt-1.5 size-2.5 rounded-full",
              event.title === "Raised" ? "bg-warning" : "bg-foreground",
            )}
          />
          <div className="grid min-w-0 gap-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="type-body font-medium [overflow-wrap:anywhere]">
                {event.title}
              </p>
              <time dateTime={event.at} className="type-help">
                {when(event.at)}
              </time>
            </div>
            {event.detail ? (
              <p className="type-help [overflow-wrap:anywhere]">
                {event.detail}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A reference as the provider knows it, to take to the provider's own page. */
function Reference({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="type-identifier [overflow-wrap:anywhere]">{value}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Copy ${value}`}
        onClick={() => {
          navigator.clipboard.writeText(value).then(
            () => toast.success("Copied"),
            () => toast.error("Could not copy. Select it and copy it."),
          );
        }}
      >
        <Copy aria-hidden />
      </Button>
    </span>
  );
}

type Asking = "none" | "refund" | "settled" | undefined;

/**
 * UI-SPEC 4.4 item 160: one exception. What happened and what to do about
 * it lead; the evidence follows. The payer's number is whole here, so
 * opening the case is written where the business can see it.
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
  const ours = item?.owner === "OPERATOR";
  const mayRefund =
    me.data?.operator.permissions.includes("refund.initiate") === true;
  const refundable =
    open &&
    mayRefund &&
    attempt?.status === "SUCCEEDED" &&
    item.refunds.length === 0;
  const about = item && read(item);
  const status = attempt && ATTEMPT_WORDS[attempt.status];
  // A wrong amount and a second payment are put right by giving it back.
  const refundFirst =
    refundable && ["AMOUNT_MISMATCH", "DUPLICATE_PAYMENT"].includes(item.kind);
  const reference =
    typeof item?.detail.reference === "string" ? item.detail.reference : null;
  const theirs =
    typeof item?.detail.providerReference === "string"
      ? item.detail.providerReference
      : null;
  const batch =
    typeof item?.detail.batch === "string" ? item.detail.batch : null;
  const close = () => {
    setAsking(undefined);
  };
  const refundButton = refundable ? (
    <Button
      variant={refundFirst ? "default" : "outline"}
      onClick={() => {
        setAsking("refund");
      }}
    >
      Refund the customer
    </Button>
  ) : null;

  return (
    <section className="grid gap-5">
      <BackTo href="/console/exceptions" />
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<RecordSkeleton facts={5} parts={3} />}
      />
      {item && about ? (
        <RecordPage
          icon={about.icon}
          title={KIND_WORDS[item.kind]}
          subtitle={
            <Link
              href={`/console/businesses/${businessId}`}
              className="underline-offset-4 hover:underline"
            >
              {item.businessName}
            </Link>
          }
          badge={
            <Badge variant={open ? "warning" : "secondary"}>
              {open ? `Open for ${age(item.since)}` : "Closed"}
            </Badge>
          }
          facts={[
            ["Whose to act", ownerWord(item)],
            ["Raised", when(item.since)],
            ["Closed", item.resolvedAt ? when(item.resolvedAt) : null],
            ["Sale", item.sale?.number],
          ]}
          note={
            <>
              <span className="font-medium text-foreground">
                What the business reads.
              </span>{" "}
              {issueWords(item.kind).means}
            </>
          }
        >
          <Part title="What happened">
            <p className="type-body max-w-prose">{about.happened}</p>
            <FigureRow items={about.figures} />
          </Part>

          {open ? (
            <Part title="What to do">
              <p className="type-body max-w-prose">{about.next}</p>
              {ours || refundable ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {refundFirst ? refundButton : null}
                  {ours ? (
                    <>
                      <Button
                        variant={refundFirst ? "outline" : "default"}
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
                  {refundFirst ? null : refundButton}
                </div>
              ) : null}
              <p className="type-help max-w-prose">
                You are asked for a reason. The business sees it, and it is kept
                in the audit trail.
              </p>
            </Part>
          ) : null}

          <Part title="Timeline">
            <Timeline item={item} />
          </Part>

          {attempt ? (
            <Part
              title="The payment"
              actions={
                <Badge variant={status?.tone ?? "secondary"}>
                  {status?.word ?? attempt.status}
                </Badge>
              }
            >
              <FactList
                rows={[
                  ["Amount", cedis(attempt.amount)],
                  [
                    "Paid by",
                    `${localPhone(attempt.payer)}, ${attempt.network}`,
                  ],
                  [
                    "Paid with",
                    CHANNEL_WORDS[attempt.channel] ?? attempt.channel,
                  ],
                  ["Provider's fee", cedis(attempt.providerFee) || "Not known"],
                  ["Omari's fee", cedis(attempt.platformFee)],
                  ["Due to the wallet", cedis(attempt.net)],
                  [
                    "Payout",
                    PAYOUT_WORDS[attempt.settlementStatus] ??
                      attempt.settlementStatus,
                  ],
                ]}
              />
            </Part>
          ) : null}

          {attempt || reference || batch ? (
            <Part title="References">
              <FactList
                rows={(
                  [
                    ["Omari's", attempt?.reference ?? reference],
                    ["The provider's", attempt?.providerReference ?? theirs],
                    ["The payout's", batch],
                  ] as const
                ).map(([label, value]) => [
                  label,
                  value ? <Reference value={value} /> : null,
                ])}
              />
            </Part>
          ) : null}

          {item.sale ? (
            <Part
              title="The sale"
              actions={
                <Badge
                  variant={
                    item.sale.status === "COMPLETED" ? "success" : "secondary"
                  }
                >
                  {SALE_WORDS[item.sale.status] ?? item.sale.status}
                </Badge>
              }
            >
              <FactList
                rows={[
                  ["Number", item.sale.number],
                  ["Total", cedis(item.sale.total)],
                ]}
              />
            </Part>
          ) : null}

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
