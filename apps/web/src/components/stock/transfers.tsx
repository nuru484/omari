"use client";

import {
  ADJUSTMENT_REASONS,
  type AdjustmentReason,
  can,
  type MembershipView,
  Quantity,
  reasonWord,
  type TransferLineView,
  type TransferRow,
  type TransferView,
  transferWord,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { NativeSelect } from "@/components/catalogue/shared";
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
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useBranchesQuery } from "@/redux/business-api";
import {
  useCancelTransferMutation,
  useReceiveTransferMutation,
  useTransferQuery,
  useTransfersQuery,
} from "@/redux/stock-api";

import { amount, BranchSelect, dayWord, itemName } from "./shared";

const standing = (status: TransferRow["status"]) =>
  status === "SENT" ? (
    <Badge variant="warning">{transferWord(status)}</Badge>
  ) : status === "RECEIVED" ? (
    <Badge variant="success">{transferWord(status)}</Badge>
  ) : (
    <Badge variant="secondary">{transferWord(status)}</Badge>
  );

const route = (row: Pick<TransferRow, "from" | "to">) =>
  `${row.from.name} to ${row.to.name}`;

/**
 * UI-SPEC 4.6 item 175: stock sent between branches, newest first, with
 * where each stands. Stock on its way is in neither branch's count until
 * the branch it is going to confirms it.
 */
export function Transfers({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const id = useId();
  const base = `/app/b/${businessId}/stock`;
  const branches = useBranchesQuery(businessId);
  const open = (branches.data ?? []).filter((one) => one.status === "OPEN");
  const [branchId, setBranchId] = useState("");
  const [status, setStatus] = useState("");
  const [after, setAfter] = useState<string>();
  const found = useTransfersQuery({
    businessId,
    ...(branchId ? { branchId } : {}),
    ...(status ? { status } : {}),
    ...(after ? { after } : {}),
  });
  const rows = found.data?.transfers ?? [];
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    setAfter(undefined);
  };
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <p className="type-help">
          <ButtonLink variant="link" size="sm" href={base}>
            Stock
          </ButtonLink>
        </p>
        <h1 className="type-page-title">Transfers</h1>
        <p className="type-help max-w-prose">
          Stock sent from one branch to another. While it is on its way it is in
          neither branch&apos;s count; it joins the branch it was sent to when
          someone there confirms what arrived. Send one from the Omari app on a
          phone at the branch it leaves.
        </p>
      </div>
      <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-2">
        <BranchSelect
          all
          open={open}
          value={branchId}
          onChange={pick(setBranchId)}
        />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-status`}>Show</FieldLabel>
          <NativeSelect
            id={`${id}-status`}
            value={status}
            onChange={(event) => {
              pick(setStatus)(event.target.value);
            }}
          >
            <option value="">Every transfer</option>
            <option value="SENT">On its way</option>
            <option value="RECEIVED">Received</option>
            <option value="CANCELLED">Called back</option>
          </NativeSelect>
        </Field>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? after
              ? "No older transfers."
              : "No transfers here yet."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="grid gap-1 border-b pb-3">
                <Link
                  href={`${base}/transfers/${row.id}`}
                  className="type-identifier w-fit font-semibold underline underline-offset-4"
                >
                  {row.number}
                </Link>
                <p className="type-body [overflow-wrap:anywhere]">
                  {route(row)}
                </p>
                <p className="type-help">
                  {row.lines} {row.lines === 1 ? "item" : "items"}, sent{" "}
                  {when(row.sentAt)}
                </p>
                <div>{standing(row.status)}</div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Transfer</TableHead>
                <TableHead className="w-2/5">From and to</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link
                      href={`${base}/transfers/${row.id}`}
                      className="type-identifier font-semibold underline underline-offset-4"
                    >
                      {row.number}
                    </Link>
                  </TableCell>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={route(row)}
                      className="line-clamp-2 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {route(row)}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">{row.lines}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {when(row.sentAt)}
                  </TableCell>
                  <TableCell>{standing(row.status)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "Newest transfers", more: "Older transfers" }}
      />
    </section>
  );
}

const sentWords = (line: TransferLineView) =>
  `${amount(line.count, line.unit)}${
    line.count === line.baseQuantity
      ? ""
      : ` (${amount(line.baseQuantity, line.baseUnit)})`
  }`;

const batchWords = (line: TransferLineView) =>
  line.batch
    ? `Batch ${line.batch.number}, ${
        line.batch.expiresOn
          ? `last day ${dayWord(line.batch.expiresOn)}`
          : "does not expire"
      }`
    : null;

/** What the destination found, said only once it has confirmed. */
const arrivedWords = (line: TransferLineView) =>
  line.received === null
    ? null
    : line.received === line.baseQuantity
      ? "Arrived as sent"
      : `Arrived as ${amount(line.received, line.baseUnit)}${
          line.reason ? `: ${reasonWord(line.reason).toLowerCase()}` : ""
        }`;

/** What was typed as a count, in thousandths, or null when it is not one. */
function typedCount(text: string): bigint | null {
  try {
    const count = Quantity.parse(text);
    return count < 0n ? null : count;
  } catch {
    return null;
  }
}

/** The destination says what arrived, line by line, with a reason where it differs. */
function Arrival({
  businessId,
  onDone,
  transfer,
}: {
  businessId: string;
  onDone: () => void;
  transfer: TransferView;
}) {
  const id = useId();
  const [receive, state] = useReceiveTransferMutation();
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      transfer.lines.map((line) => [
        line.id,
        Quantity.format(Quantity.fromWire(line.count)),
      ]),
    ),
  );
  const [reasons, setReasons] = useState<Record<string, AdjustmentReason>>({});
  const [checked, setChecked] = useState(false);
  const counts = new Map(
    transfer.lines.map((line) => [line.id, typedCount(typed[line.id] ?? "")]),
  );
  const differs = (line: TransferLineView) => {
    const count = counts.get(line.id);
    return (
      count !== null && count !== undefined && count !== BigInt(line.count)
    );
  };
  const wrong = transfer.lines.some((line) => counts.get(line.id) === null);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (wrong) return;
    void receive({
      businessId,
      lines: transfer.lines.filter(differs).map((line) => ({
        count: Quantity.toWire(Quantity.of(counts.get(line.id) ?? 0n)),
        id: line.id,
        reason: reasons[line.id] ?? "CORRECTION",
      })),
      transferId: transfer.id,
    }).then((result) => {
      if (!result.error) onDone();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-2xl">
      <h2 className="type-section-title">What arrived</h2>
      <p className="type-help">
        Count each item as it came. Change a number only where it differs from
        what was sent, and say why.
      </p>
      <ChangeError error={state.error} />
      <ul className="grid gap-3">
        {transfer.lines.map((line) => {
          const bad = checked && counts.get(line.id) === null;
          return (
            <li
              key={line.id}
              className="grid gap-3 rounded-control border bg-card p-4"
            >
              <div className="grid gap-0.5">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {itemName(line)}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  Sent {sentWords(line)}
                  {batchWords(line) ? `. ${batchWords(line) ?? ""}` : ""}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  className="min-w-0"
                  {...(bad ? { "data-invalid": true } : {})}
                >
                  <FieldLabel htmlFor={`${id}-${line.id}-count`}>
                    How many {line.unit} arrived
                  </FieldLabel>
                  <Input
                    placeholder="12"
                    id={`${id}-${line.id}-count`}
                    value={typed[line.id] ?? ""}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={12}
                    aria-invalid={bad ? true : undefined}
                    onChange={(event) => {
                      setTyped((now) => ({
                        ...now,
                        [line.id]: event.target.value,
                      }));
                    }}
                  />
                  {bad ? (
                    <FieldError>
                      Enter how many arrived, such as 3 or 0.
                    </FieldError>
                  ) : null}
                </Field>
                {differs(line) ? (
                  <Field className="min-w-0">
                    <FieldLabel htmlFor={`${id}-${line.id}-reason`}>
                      Why it differs
                    </FieldLabel>
                    <NativeSelect
                      id={`${id}-${line.id}-reason`}
                      value={reasons[line.id] ?? "CORRECTION"}
                      onChange={(event) => {
                        const reason = ADJUSTMENT_REASONS.find(
                          (one) => one === event.target.value,
                        );
                        if (reason)
                          setReasons((now) => ({ ...now, [line.id]: reason }));
                      }}
                    >
                      {ADJUSTMENT_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reasonWord(reason)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving" : "Confirm what arrived"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={state.isLoading}
          onClick={onDone}
        >
          Not now
        </Button>
      </div>
    </form>
  );
}

/** A manager calls a transfer back, saying why. */
function CallBack({
  businessId,
  onClose,
  transfer,
}: {
  businessId: string;
  onClose: () => void;
  transfer: TransferView;
}) {
  const id = useId();
  const [cancel, state] = useCancelTransferMutation();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 3) {
              setProblem("Say why, in a few words.");
              return;
            }
            setProblem(undefined);
            void cancel({
              businessId,
              reason: reason.trim(),
              transferId: transfer.id,
            }).then((result) => {
              if (!result.error) onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>Call transfer {transfer.number} back?</DialogTitle>
            <DialogDescription>
              Its stock goes back into {transfer.from.name}&apos;s count, and it
              can no longer be confirmed at {transfer.to.name}. Do this only if
              the goods have not left, or have come back.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Why</FieldLabel>
            <Textarea
              placeholder="Sent to the wrong branch"
              id={`${id}-reason`}
              value={reason}
              maxLength={300}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Keep it
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Calling back" : "Call it back"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * UI-SPEC 4.6 item 176: one transfer, with what was sent and, once the
 * branch it went to has confirmed it, what arrived. While it is on its way
 * that branch confirms it here, and a manager can call it back.
 */
export function TransferRecord({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const { transferId } = useParams<{ transferId: string }>();
  const found = useTransferQuery({ businessId, transferId });
  const [doing, setDoing] = useState<"arrival" | "call-back" | null>(null);
  const transfer = found.data;
  const onItsWay = transfer?.status === "SENT";
  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href={`/app/b/${businessId}/stock/transfers`}
          className="type-help w-fit hover:underline"
        >
          Back to transfers
        </Link>
        <h1 className="type-page-title">
          Transfer{" "}
          {transfer ? (
            <span className="type-identifier">{transfer.number}</span>
          ) : null}
        </h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {transfer ? (
        <>
          <div className="grid max-w-prose gap-2">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {route(transfer)}
            </p>
            <div>{standing(transfer.status)}</div>
            <p className="type-help [overflow-wrap:anywhere]">
              Sent {when(transfer.sentAt)}
              {transfer.sentBy ? ` by ${transfer.sentBy}` : ""}
            </p>
            {transfer.status === "RECEIVED" ? (
              <p className="type-help [overflow-wrap:anywhere]">
                Confirmed {when(transfer.closedAt)}
                {transfer.closedBy ? ` by ${transfer.closedBy}` : ""}
              </p>
            ) : null}
            {transfer.status === "CANCELLED" ? (
              <p className="type-body [overflow-wrap:anywhere]">
                Called back {when(transfer.closedAt)}
                {transfer.closedBy ? ` by ${transfer.closedBy}` : ""}
                {transfer.cancelReason ? `: ${transfer.cancelReason}` : ""}
              </p>
            ) : null}
            {transfer.note ? (
              <p className="type-body [overflow-wrap:anywhere]">
                {transfer.note}
              </p>
            ) : null}
            {onItsWay ? (
              <p className="type-help">
                On its way: it is in neither branch&apos;s count until{" "}
                {transfer.to.name} confirms what arrived.
              </p>
            ) : null}
          </div>

          {doing === "arrival" ? (
            <Arrival
              businessId={businessId}
              transfer={transfer}
              onDone={() => {
                setDoing(null);
              }}
            />
          ) : (
            <>
              <div className="grid gap-2">
                <h2 className="type-section-title">What was sent</h2>
                <ul className="grid gap-3 sm:max-w-2xl">
                  {transfer.lines.map((line) => (
                    <li key={line.id} className="grid gap-0.5 border-b pb-3">
                      <p className="type-body font-semibold [overflow-wrap:anywhere]">
                        {itemName(line)}
                      </p>
                      <p className="type-body [overflow-wrap:anywhere]">
                        {sentWords(line)}
                      </p>
                      {batchWords(line) ? (
                        <p className="type-help [overflow-wrap:anywhere]">
                          {batchWords(line)}
                        </p>
                      ) : null}
                      {arrivedWords(line) ? (
                        <p
                          className={
                            line.received === line.baseQuantity
                              ? "type-help"
                              : "type-body text-warning font-semibold"
                          }
                        >
                          {arrivedWords(line)}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
              {onItsWay ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {can(me.role, "transfer.receive") ? (
                    <Button
                      onClick={() => {
                        setDoing("arrival");
                      }}
                    >
                      Confirm what arrived
                    </Button>
                  ) : null}
                  {can(me.role, "stock.adjust") ? (
                    <Button
                      variant="outline"
                      className="text-destructive"
                      onClick={() => {
                        setDoing("call-back");
                      }}
                    >
                      Call it back
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
          {doing === "call-back" ? (
            <CallBack
              businessId={businessId}
              transfer={transfer}
              onClose={() => {
                setDoing(null);
              }}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}
