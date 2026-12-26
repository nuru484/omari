"use client";

import { usePageSize } from "@/hooks/use-page-size";
import {
  type BatchRow,
  batchState,
  batchWord,
  can,
  type MembershipView,
  Money,
  newId,
  Quantity,
} from "@omari/core";
import { ListSkeleton, TableSkeleton } from "@/components/skeletons";
import { BackTo } from "@/components/business/detail";
import Link from "next/link";
import { dayWord } from "@/lib/day";
import { DateField } from "@/components/ui/date-field";
import { useParams, useSearchParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { SelectField } from "@/components/ui/select-field";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useBatchBuyersQuery,
  useBatchesQuery,
  useCorrectBatchMutation,
  useWriteOffMutation,
} from "@/redux/stock-api";

import {
  amount,
  BranchSelect,
  itemName,
  todayInGhana,
  useBranch,
} from "./shared";

/** How a batch stands today, as a chip a reader cannot misread. */
function standing(batch: BatchRow, today: string) {
  const { state } = batchState(batch.expiresOn, today);
  const words = batchWord(batch.expiresOn, today);
  return state === "EXPIRED" ? (
    <Badge variant="failed">{words}</Badge>
  ) : state === "SOON" ? (
    <Badge variant="warning">{words}</Badge>
  ) : (
    <Badge variant="secondary">{words}</Badge>
  );
}

const lastDay = (batch: BatchRow) =>
  batch.expiresOn ? dayWord(batch.expiresOn) : "Does not expire";

/** What was typed as a count, in thousandths, or null when it is not one. */
function typedQuantity(text: string): null | Quantity {
  try {
    return Quantity.parse(text);
  } catch {
    return null;
  }
}

/** Takes expired stock of one batch off the book: how much, and a note. */
function WriteOff({
  batch,
  businessId,
  onClose,
}: {
  batch: BatchRow;
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [writeOff, state] = useWriteOffMutation();
  // One id for this dialog: sent twice, it is written off once.
  const [writeOffId] = useState(newId);
  const held = Quantity.format(Quantity.fromWire(batch.onHand));
  const [typed, setTyped] = useState(held);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const quantity = typedQuantity(typed);
    if (
      quantity === null ||
      quantity <= 0n ||
      quantity > BigInt(batch.onHand)
    ) {
      setProblem(`Enter how many to write off, up to ${held}.`);
      return;
    }
    setProblem(undefined);
    void writeOff({
      body: {
        batchId: batch.id,
        branchId: batch.branchId,
        id: writeOffId,
        note: note.trim() || null,
        quantity: Quantity.toWire(quantity),
      },
      businessId,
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
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Write off batch {batch.number}?
            </DialogTitle>
            <DialogDescription>
              {itemName(batch)}. It comes off your stock and stays in the record
              as expired stock written off. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-quantity`}>
              How many {batch.baseUnit} to write off
            </FieldLabel>
            <Input
              placeholder="6"
              id={`${id}-quantity`}
              value={typed}
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(undefined);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>
                The batch holds {amount(batch.onHand, batch.baseUnit)}.
              </FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note (optional)</FieldLabel>
            <Input
              placeholder="Spoiled in the heat"
              id={`${id}-note`}
              value={note}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Writing off" : "Write off"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Puts a batch's last day right, when it was entered wrongly. */
function CorrectDate({
  batch,
  businessId,
  onClose,
}: {
  batch: BatchRow;
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [correct, state] = useCorrectBatchMutation();
  const [date, setDate] = useState(batch.expiresOn ?? "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void correct({
              batchId: batch.id,
              businessId,
              expiresOn: date || null,
            }).then((result) => {
              if (!result.error) onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Correct the last day of batch {batch.number}
            </DialogTitle>
            <DialogDescription>
              {itemName(batch)}. Use this when the date was typed wrongly. It
              changes which batch sells first from now on, and nothing already
              sold. The change is kept in the audit trail.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-date`}>
              Last day it may be sold
            </FieldLabel>
            <DateField
              clearable
              id={`${id}-date`}
              value={date}
              onChange={(next) => {
                setDate(next);
              }}
            />
            <FieldDescription>
              Leave it empty if it does not expire.
            </FieldDescription>
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save the date"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Asking =
  { batch: BatchRow; kind: "date" } | { batch: BatchRow; kind: "write-off" };

/**
 * UI-SPEC 4.6 items 166, 168 and 170: the batches a branch holds, by last
 * day, with what is past its date or close to it. A manager writes expired
 * stock off, a batch at a time, and puts a wrongly entered date right.
 * Only products that track batches appear here.
 */
export function Expiry({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const id = useId();
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  const [show, setShow] = useState("30");
  const [asking, setAsking] = useState<Asking>();
  const today = todayInGhana();
  const found = useBatchesQuery(
    {
      branchId,
      businessId,
      ...(show === "expired"
        ? { expired: "1" as const }
        : show === "all"
          ? {}
          : { within: show }),
    },
    { skip: !branchId },
  );
  const rows = found.data?.batches ?? [];
  const costs = rows.some((row) => "value" in row);
  const writesOff = can(me.role, "stock.write_off");
  const corrects = can(me.role, "stock.adjust");
  const value = (row: BatchRow) =>
    row.value ? Money.format(Money.fromWire(row.value)) : "Not known";
  const actions = (row: BatchRow) => (
    <div className="flex flex-wrap gap-1">
      {writesOff && batchState(row.expiresOn, today).state === "EXPIRED" ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => {
            setAsking({ batch: row, kind: "write-off" });
          }}
        >
          Write off
        </Button>
      ) : null}
      {corrects ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAsking({ batch: row, kind: "date" });
          }}
        >
          Correct date
        </Button>
      ) : null}
      <ButtonLink
        variant="ghost"
        size="sm"
        href={`${base}/batches/${row.id}?name=${encodeURIComponent(`${itemName(row)}, batch ${row.number}`)}`}
      >
        Who bought it
      </ButtonLink>
    </div>
  );

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Expiry</h1>
        <p className="type-help max-w-prose">
          Stock that is kept in batches, by its last day. Omari sells the batch
          that expires first. Stock past its date stays on your book until a
          manager writes it off.
        </p>
      </div>
      <div className="list-filters grid gap-3">
        <BranchSelect open={open} value={branchId} onChange={setPicked} />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-show`}>Show</FieldLabel>
          <SelectField
            id={`${id}-show`}
            value={show}
            onChange={(next) => {
              setShow(next);
            }}
          >
            <option value="expired">Past its date</option>
            <option value="30">Expiring within 30 days</option>
            <option value="60">Expiring within 60 days</option>
            <option value="90">Expiring within 90 days</option>
            <option value="all">Every batch</option>
          </SelectField>
        </Field>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading || found.isUninitialized}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? show === "all"
              ? "No batches here. Turn on Tracks batches for a product, then receive it with its batch number."
              : show === "expired"
                ? "Nothing here is past its date."
                : `Nothing here expires within ${show} days.`
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={["Item", "Batch", "Last day", "On hand", "Actions"]}
            right={["On hand"]}
            end="badge"
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-1">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {itemName(row)}
                </p>
                <p className="type-body [overflow-wrap:anywhere]">
                  Batch {row.number}, {amount(row.onHand, row.baseUnit)}
                  {costs ? `, worth ${value(row)}` : ""}
                </p>
                {row.expiresOn ? (
                  <p className="type-help">Last day: {lastDay(row)}</p>
                ) : null}
                <div>{standing(row, today)}</div>
                {actions(row)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-1/3">Item</TableHead>
                <TableHead className="w-1/5">Batch</TableHead>
                <TableHead>Last day</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                {costs ? (
                  <TableHead className="text-right">Value</TableHead>
                ) : null}
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-1/3 max-w-0">
                    <span
                      title={itemName(row)}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {itemName(row)}
                    </span>
                  </TableCell>
                  <TableCell className="w-1/5 max-w-0 whitespace-normal [overflow-wrap:anywhere]">
                    {row.number}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {row.expiresOn ? (
                      <span className="block whitespace-nowrap">
                        {lastDay(row)}
                      </span>
                    ) : null}
                    {standing(row, today)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {amount(row.onHand, row.baseUnit)}
                  </TableCell>
                  {costs ? (
                    <TableCell className="text-right whitespace-nowrap">
                      {value(row)}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <div className="-ml-2.5">{actions(row)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {found.data?.more ? (
            <p className="type-help">
              The first 200 batches. Choose a shorter time to see fewer.
            </p>
          ) : null}
        </>
      ) : null}
      {asking?.kind === "write-off" ? (
        <WriteOff
          batch={asking.batch}
          businessId={businessId}
          onClose={() => {
            setAsking(undefined);
          }}
        />
      ) : null}
      {asking?.kind === "date" ? (
        <CorrectDate
          batch={asking.batch}
          businessId={businessId}
          onClose={() => {
            setAsking(undefined);
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * UI-SPEC 4.6 item 169: the sales that took goods from one batch, newest
 * first, with the customer where the sale recorded one. For a recall, or a
 * customer who comes back about what they bought.
 */
export function BatchBuyers({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const { batchId } = useParams<{ batchId: string }>();
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  // The batch's own words come with the link: the list itself is of sales.
  const name = useSearchParams().get("name") ?? "";
  const found = useBatchBuyersQuery({
    batchId,
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.buyers ?? [];
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <BackTo href={`/app/b/${businessId}/stock/expiry`}>
          Back to expiry
        </BackTo>
        <h1 className="type-page-title">Who bought this batch</h1>
        {name ? (
          <p className="type-body [overflow-wrap:anywhere]">{name}</p>
        ) : null}
        <p className="type-help max-w-prose">
          Every sale that took goods from this batch. A customer shows where the
          sale named one.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? after
              ? "No more sales."
              : "Nothing has been sold from this batch yet."
            : undefined
        }
        skeleton={<ListSkeleton bare rows={4} />}
      />
      {rows.length > 0 ? (
        <ul className="grid gap-3 sm:max-w-2xl">
          {rows.map((row) => (
            <li key={row.sale.id} className="list-line grid gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link
                  href={`/app/b/${businessId}/sales/${row.sale.id}`}
                  className="type-identifier min-w-0 font-medium underline-offset-4 hover:underline"
                >
                  {row.sale.number}
                </Link>
                <span className="type-body flex-none">
                  Took {Quantity.format(Quantity.fromWire(row.quantity))}
                </span>
              </div>
              <p className="type-body [overflow-wrap:anywhere]">
                {row.customer ? (
                  <>
                    {row.customer.name},{" "}
                    <span className="whitespace-nowrap">
                      {row.customer.phone}
                    </span>
                  </>
                ) : (
                  "No customer on the sale"
                )}
              </p>
              <p className="type-help">{when(row.occurredAt)}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <Pager
        shown={(found.data?.buyers ?? []).length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "Newest sales", more: "Older sales" }}
      />
    </section>
  );
}
