"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  type AttentionRow,
  can,
  ERRORS,
  isErrorCode,
  type MembershipView,
  methodWord,
  Quantity,
  type TenderMethod,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { AttentionTabs } from "@/components/business/attention-tabs";
import { FactList } from "@/components/business/detail";
import { saved } from "@/components/edit-part";
import {
  ChangeError,
  Confirm,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAttentionQuery, useReviewOpMutation } from "@/redux/sales-api";

/** Why the server did not simply apply it, in a manager's words. */
const WHY: Record<string, string> = {
  AMOUNT_MISMATCH: "The items and the total on it do not add up.",
  BUSINESS_SUSPENDED: "It was sent while this business was suspended.",
  CONFLICT: "Another sale already has its number.",
  CUSTOMER_REQUIRED: "It was sold on credit, but no customer was chosen.",
  DEVICE_REVOKED:
    "It came from a phone that had been removed from this business.",
  NOT_FOUND: "It has a product or a customer that is not in your lists.",
  OPERATION_UNKNOWN:
    "The app on that phone is a version Omari cannot read yet.",
  VALIDATION_FAILED: "Something on it was missing or not written properly.",
};
export function whyWord(row: Pick<AttentionRow, "code" | "status">): string {
  if (row.code === "FORBIDDEN")
    return row.status === "HELD"
      ? "Whoever made it has since been suspended, or may no longer do this."
      : "Whoever sold it may not sell at this branch.";
  if (row.code && WHY[row.code]) return WHY[row.code] ?? "";
  return row.code && isErrorCode(row.code)
    ? ERRORS[row.code].message
    : "Omari could not record it by itself.";
}

/** What a manager can do about it, and what each choice does. */
export function nextWord(row: Pick<AttentionRow, "status" | "type">): string {
  if (row.status === "REJECTED")
    return "It will not be recorded. If money or goods changed hands, record it again yourself, then press I have seen it to take it off this list.";
  return row.type === "sale.record"
    ? "Accept if the sale really happened: it joins your sales and its items leave your stock. Reject if it did not: nothing is recorded."
    : "Accept if it is right: it is recorded as it was sent. Reject if it is not: nothing is recorded.";
}

/** "Sale K7-000012", "Customer Ama Mensah": what an operation is, in words. */
export function whatWord(row: Pick<AttentionRow, "about" | "type">): string {
  const kind =
    row.type === "sale.record"
      ? "Sale"
      : row.type === "customer.upsert"
        ? "Customer"
        : row.type === "credit.repayment"
          ? "Credit repayment"
          : "Something Omari cannot read";
  return row.about ? `${kind} ${row.about}` : kind;
}

function Reject({
  businessId,
  onClose,
  row,
}: {
  businessId: string;
  onClose: () => void;
  row: AttentionRow;
}) {
  const id = useId();
  const [review, state] = useReviewOpMutation();
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!note.trim()) {
      setProblem("Say why, so the record explains itself.");
      return;
    }
    setProblem(undefined);
    void review({
      action: "REJECT",
      businessId,
      note: note.trim(),
      opId: row.opId,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form
          onSubmit={submit}
          noValidate
          className="grid grid-cols-[minmax(0,1fr)] gap-5"
        >
          <DialogHeader>
            <DialogTitle>Reject {whatWord(row)}?</DialogTitle>
            <DialogDescription>
              Nothing is sold and no stock moves. It cannot be accepted
              afterwards.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-note`}>Why</FieldLabel>
            <Textarea
              placeholder="Customer did not pay"
              id={`${id}-note`}
              value={note}
              maxLength={300}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setNote(event.target.value);
                if (event.target.value.trim()) setProblem(undefined);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Working" : "Reject it"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const status = (row: AttentionRow) => (
  <Badge variant={row.status === "HELD" ? "warning" : "destructive"}>
    {row.status === "HELD" ? "Waiting for you" : "Not recorded"}
  </Badge>
);

/** "2", "1.5": a count that came in thousandths. */
const many = (count: null | string) =>
  count && /^\d+$/.test(count)
    ? Quantity.format(Quantity.of(BigInt(count)))
    : "";

/**
 * One item whole, as the phone sent it, and the decision on it: what was
 * sold, how it was paid, who sent it and why it was not simply recorded.
 */
function Look({
  businessId,
  decides,
  onAccept,
  onClose,
  onReject,
  row,
}: {
  businessId: string;
  decides: boolean;
  onAccept: () => void;
  onClose: () => void;
  onReject: () => void;
  row: AttentionRow;
}) {
  const [review, state] = useReviewOpMutation();
  const held = row.status === "HELD";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        <div className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pr-8 [overflow-wrap:anywhere]">
              {whatWord(row)}
              {status(row)}
            </DialogTitle>
            <DialogDescription>{whyWord(row)}</DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          {row.items.length > 0 ? (
            <section className="grid gap-1">
              <h3 className="type-field-label">What was sold</h3>
              <ul className="divide-y">
                {row.items.map((item, at) => (
                  <li
                    key={at}
                    className="type-body flex items-baseline justify-between gap-4 py-2"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {item.count ? `${many(item.count)} x ` : ""}
                      {item.name}
                    </span>
                    {item.total ? (
                      <span className="flex-none tabular-nums">
                        {money(item.total)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="border-t border-dashed border-border-strong pt-1">
            <FactList
              rows={[
                [
                  row.type === "sale.record" ? "Total" : "Amount",
                  row.amount ? money(row.amount) : null,
                ],
                [
                  "Paid by",
                  row.paid
                    .map((one) =>
                      row.paid.length > 1
                        ? `${methodWord(one.method as TenderMethod)} ${money(one.amount)}`
                        : methodWord(one.method as TenderMethod),
                    )
                    .join(", "),
                ],
                ["Sent by", row.member],
                ["Phone", row.device],
                ["Made", row.occurredAt ? when(row.occurredAt) : null],
                ["Reached Omari", when(row.receivedAt)],
              ]}
            />
          </div>
          {decides ? <p className="type-help">{nextWord(row)}</p> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Close
            </DialogClose>
            {!decides ? null : held ? (
              <>
                <Button variant="destructive-outline" onClick={onReject}>
                  Reject
                </Button>
                <Button onClick={onAccept}>Accept</Button>
              </>
            ) : (
              <Button
                disabled={state.isLoading}
                onClick={() => {
                  void review({
                    action: "DISMISS",
                    businessId,
                    note: null,
                    opId: row.opId,
                  }).then((result) => {
                    if (result.error) return;
                    saved("Taken off the list");
                    onClose();
                  });
                }}
              >
                {state.isLoading ? "Working" : "I have seen it"}
              </Button>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const COLUMNS = [
  "Item",
  "Why, and what to do",
  "Sent by",
  "Made",
  "Amount",
  "Status",
  "Actions",
] as const;
const SHOWN = [
  ["", "All"],
  ["HELD", "Waiting for you"],
  ["REJECTED", "Not recorded"],
] as const;

/**
 * UI-SPEC 4.3 items 115 and 116: what a phone sent that the server did not
 * simply apply. A held one waits for a manager to accept, which applies it
 * exactly as the phone sent it, or to reject with the reason. A rejected
 * one stays until someone has seen it.
 */
export function NeedsAttention({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/sales`;
  const [only, setOnly] = useState<"" | AttentionRow["status"]>("");
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useAttentionQuery({
    businessId,
    ...(after ? { after } : {}),
    ...(only ? { status: only } : {}),
    limit,
  });
  const [review] = useReviewOpMutation();
  const [asking, setAsking] = useState<{
    kind: "accept" | "look" | "reject";
    row: AttentionRow;
  }>();
  const close = () => {
    setAsking(undefined);
  };
  const rows = found.data?.ops ?? [];
  const decides = can(me, "sale.approve_override");
  const look = (row: AttentionRow) => (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Review ${whatWord(row)}`}
      onClick={() => {
        setAsking({ kind: "look", row });
      }}
    >
      Review
    </Button>
  );

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Needs attention</h1>
      <AttentionTabs me={me} at="sales/attention" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          Sales and payments your staff made that Omari could not record by
          itself. None of them is in your figures yet.
        </p>
        <ButtonLink variant="outline" href={`${base}?flagged=1`}>
          Sales to check
        </ButtonLink>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {SHOWN.map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={only === value ? "default" : "outline"}
            aria-pressed={only === value}
            onClick={() => {
              setOnly(value);
              setAfter(undefined);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "Nothing is waiting for you."
            : undefined
        }
        skeleton={<PageBody of="sales/attention" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[60rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.opId} className="list-line grid gap-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <p className="type-body font-semibold [overflow-wrap:anywhere]">
                      {whatWord(row)}
                    </p>
                    <p className="type-body">{whyWord(row)}</p>
                    <p className="type-help">{nextWord(row)}</p>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {[row.member, when(row.occurredAt ?? row.receivedAt)]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  {row.amount ? (
                    <span className="type-body flex-none font-semibold tabular-nums">
                      {money(row.amount)}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-3">
                  {status(row)}
                  {look(row)}
                </div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[60rem]/main:table">
            <TableHeader>
              <TableRow>
                {COLUMNS.map((column) => (
                  <TableHead
                    key={column}
                    className={column === "Amount" ? "text-right" : ""}
                  >
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.opId}>
                  <TableCell className="min-w-32 font-medium whitespace-normal [overflow-wrap:anywhere]">
                    {whatWord(row)}
                  </TableCell>
                  <TableCell className="min-w-72 whitespace-normal">
                    <p>{whyWord(row)}</p>
                    <p className="type-help">{nextWord(row)}</p>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <p
                      className="line-clamp-2 [overflow-wrap:anywhere]"
                      title={row.member ?? undefined}
                    >
                      {row.member ?? "Nobody named"}
                    </p>
                    <p
                      className="type-help line-clamp-2 [overflow-wrap:anywhere]"
                      title={row.device}
                    >
                      {row.device}
                    </p>
                  </TableCell>
                  <TableCell>
                    {when(row.occurredAt ?? row.receivedAt)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.amount ? money(row.amount) : ""}
                  </TableCell>
                  <TableCell>{status(row)}</TableCell>
                  <TableCell>{look(row)}</TableCell>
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
        words={{ first: "Back to the newest", more: "Older items" }}
        onPage={setAfter}
      />
      {asking?.kind === "look" ? (
        <Look
          businessId={businessId}
          decides={decides}
          row={asking.row}
          onClose={close}
          onAccept={() => {
            setAsking({ kind: "accept", row: asking.row });
          }}
          onReject={() => {
            setAsking({ kind: "reject", row: asking.row });
          }}
        />
      ) : null}
      {asking?.kind === "accept" ? (
        <Confirm
          title={`Accept ${whatWord(asking.row)}?`}
          confirmLabel="Accept it"
          onClose={close}
          onConfirm={async () =>
            (
              await review({
                action: "ACCEPT",
                businessId,
                note: null,
                opId: asking.row.opId,
              })
            ).error
          }
        >
          It is recorded exactly as the phone sent it
          {asking.row.occurredAt
            ? `, at the time it was made (${when(asking.row.occurredAt)})`
            : ""}
          . A sale takes its items from stock.
        </Confirm>
      ) : null}
      {asking?.kind === "reject" ? (
        <Reject businessId={businessId} row={asking.row} onClose={close} />
      ) : null}
    </section>
  );
}
