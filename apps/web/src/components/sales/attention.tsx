"use client";

import { usePageSize } from "@/hooks/use-page-size";
import {
  type AttentionRow,
  can,
  ERRORS,
  isErrorCode,
  type MembershipView,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton } from "@/components/skeletons";
import {
  type CallError,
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
import { Textarea } from "@/components/ui/textarea";
import { useAttentionQuery, useReviewOpMutation } from "@/redux/sales-api";

/** Why the server did not simply apply it, in a manager's words. */
const WHY: Record<string, string> = {
  AMOUNT_MISMATCH: "Its numbers did not add up.",
  BUSINESS_SUSPENDED: "Sent while the business was suspended.",
  CONFLICT: "Its sale number is already used by another sale.",
  CUSTOMER_REQUIRED: "A credit sale that names no customer.",
  DEVICE_REVOKED: "Sent by a phone after it was revoked.",
  NOT_FOUND: "It names a product or a customer the business does not have.",
  OPERATION_UNKNOWN:
    "Sent by a version of the app this server does not know yet.",
  VALIDATION_FAILED: "The server could not read it.",
};
export function whyWord(row: Pick<AttentionRow, "code" | "status">): string {
  if (row.code === "FORBIDDEN")
    return row.status === "HELD"
      ? "Sold by someone who has since been suspended."
      : "Sold by someone who may not sell at this branch.";
  if (row.code && WHY[row.code]) return WHY[row.code] ?? "";
  return row.code && isErrorCode(row.code)
    ? ERRORS[row.code].message
    : "The server did not apply it.";
}

/** "Sale K7-000012", "Customer Ama Mensah": what an operation is, in words. */
export function whatWord(row: Pick<AttentionRow, "about" | "type">): string {
  const kind =
    row.type === "sale.record"
      ? "Sale"
      : row.type === "customer.upsert"
        ? "Customer"
        : "Something this server does not know";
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

/**
 * UI-SPEC 4.3 items 115 and 116: what a phone sent that the server did not
 * simply apply. A held one waits for a manager to accept, which applies it
 * exactly as the phone sent it, or to reject with the reason. A rejected
 * one stays until someone has seen it.
 */
export function NeedsAttention({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/sales`;
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useAttentionQuery({
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const [review] = useReviewOpMutation();
  const [asking, setAsking] = useState<{
    kind: "accept" | "reject";
    row: AttentionRow;
  }>();
  const [failed, setFailed] = useState<{ error: CallError; opId: string }>();
  const rows = found.data?.ops ?? [];
  const decides = can(me.role, "sale.approve_override");

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Needs attention</h1>
        <p className="type-help max-w-prose">
          What your phones sent that Omari did not simply record. Held items
          wait for you to accept or reject them. Rejected items stay here until
          you have seen them.
        </p>
      </div>
      <p>
        <ButtonLink variant="outline" size="sm" href={`${base}?flagged=1`}>
          Sales to look at
        </ButtonLink>
      </p>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "Nothing is waiting for you."
            : undefined
        }
        skeleton={<ListSkeleton rows={4} lines={3} end="button" />}
      />
      <ul className="grid gap-4">
        {rows.map((row) => (
          <li key={row.opId} className="list-line grid gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                {whatWord(row)}
              </p>
              {row.amount ? (
                <span className="type-body flex-none font-semibold">
                  {money(row.amount)}
                </span>
              ) : null}
            </div>
            <div>
              <Badge
                variant={row.status === "HELD" ? "warning" : "destructive"}
              >
                {row.status === "HELD" ? "Held" : "Rejected"}
              </Badge>
            </div>
            <p className="type-body max-w-prose [overflow-wrap:anywhere]">
              {whyWord(row)}
            </p>
            <p className="type-help [overflow-wrap:anywhere]">
              From phone {row.device}
              {row.member ? `, signed in as ${row.member}` : ""}.{" "}
              {row.occurredAt ? `Made ${when(row.occurredAt)}, ` : ""}
              received {when(row.receivedAt)}.
            </p>
            {failed?.opId === row.opId ? (
              <ChangeError error={failed.error} />
            ) : null}
            {decides ? (
              <div className="flex flex-wrap gap-2">
                {row.status === "HELD" ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() => {
                        setAsking({ kind: "accept", row });
                      }}
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAsking({ kind: "reject", row });
                      }}
                    >
                      Reject
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setFailed(undefined);
                      void review({
                        action: "DISMISS",
                        businessId,
                        note: null,
                        opId: row.opId,
                      }).then((result) => {
                        if (result.error)
                          setFailed({ error: result.error, opId: row.opId });
                      });
                    }}
                  >
                    I have seen it
                  </Button>
                )}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the newest", more: "Older items" }}
        onPage={setAfter}
      />
      {asking?.kind === "accept" ? (
        <Confirm
          title={`Accept ${whatWord(asking.row)}?`}
          confirmLabel="Accept it"
          onClose={() => {
            setAsking(undefined);
          }}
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
        <Reject
          businessId={businessId}
          row={asking.row}
          onClose={() => {
            setAsking(undefined);
          }}
        />
      ) : null}
    </section>
  );
}
