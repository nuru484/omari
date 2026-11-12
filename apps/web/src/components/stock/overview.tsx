"use client";

import {
  ADJUSTMENT_REASONS,
  type AdjustmentReason,
  can,
  type MembershipView,
  Money,
  newId,
  Quantity,
  reasonWord,
  type StockRow,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState, Pager } from "@/components/business/shared";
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
import { Textarea } from "@/components/ui/textarea";
import {
  useAdjustStockMutation,
  useSetThresholdMutation,
  useStockQuery,
} from "@/redux/stock-api";

import { amount, BranchSelect, cost, itemName, useBranch } from "./shared";

const typed = (text: string): bigint | null => {
  try {
    return Quantity.parse(text);
  } catch {
    return null;
  }
};

/** UI-SPEC 4.2 item 87: change stock by hand, with the reason. */
function Adjust({
  branchId,
  businessId,
  onClose,
  row,
}: {
  branchId: string;
  businessId: string;
  onClose: () => void;
  row: StockRow;
}) {
  const id = useId();
  const [adjust, state] = useAdjustStockMutation();
  // One id for this dialog: a second press sends the same change, not another.
  const [adjustmentId] = useState(newId);
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<AdjustmentReason>("DAMAGE");
  const [note, setNote] = useState("");
  const [problems, setProblems] = useState<{
    note?: string;
    quantity?: string;
  }>({});

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const by = typed(quantity);
    const found = {
      ...(by === null || by <= 0n
        ? { quantity: "Enter how many, such as 2 or 0.5." }
        : {}),
      ...(reason === "OTHER" && !note.trim() ? { note: "Say why." } : {}),
    };
    setProblems(found);
    if (by === null || Object.keys(found).length > 0) return;
    void adjust({
      body: {
        branchId,
        id: adjustmentId,
        note: note.trim() || null,
        quantity: (direction === "remove" ? -by : by).toString(),
        reason,
        variantId: row.variantId,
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
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Adjust stock</DialogTitle>
            <DialogDescription>
              {itemName(row)}: {amount(row.onHand, row.baseUnit)} on hand. The
              change is recorded with your name and the reason.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-direction`}>Change</FieldLabel>
              <NativeSelect
                id={`${id}-direction`}
                value={direction}
                onChange={(event) => {
                  setDirection(event.target.value as "add" | "remove");
                }}
              >
                <option value="remove">Take out</option>
                <option value="add">Put in</option>
              </NativeSelect>
            </Field>
            <Field {...(problems.quantity ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-quantity`}>
                How many {row.baseUnit}
              </FieldLabel>
              <Input
                placeholder="12"
                id={`${id}-quantity`}
                value={quantity}
                inputMode="decimal"
                autoComplete="off"
                maxLength={12}
                aria-invalid={problems.quantity ? true : undefined}
                onChange={(event) => {
                  setQuantity(event.target.value);
                }}
              />
              {problems.quantity ? (
                <FieldError>{problems.quantity}</FieldError>
              ) : null}
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <NativeSelect
              id={`${id}-reason`}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value as AdjustmentReason);
              }}
            >
              {ADJUSTMENT_REASONS.map((option) => (
                <option key={option} value={option}>
                  {reasonWord(option)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field {...(problems.note ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-note`}>
              Note{reason === "OTHER" ? "" : " (if you want)"}
            </FieldLabel>
            <Textarea
              placeholder="Counted again after the delivery"
              id={`${id}-note`}
              value={note}
              rows={2}
              maxLength={300}
              aria-invalid={problems.note ? true : undefined}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
            {problems.note ? <FieldError>{problems.note}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              Save the change
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The level a branch reorders an item at. */
function Reorder({
  branchId,
  businessId,
  onClose,
  row,
}: {
  branchId: string;
  businessId: string;
  onClose: () => void;
  row: StockRow;
}) {
  const id = useId();
  const [setThreshold, state] = useSetThresholdMutation();
  const [level, setLevel] = useState(
    row.reorderAt ? Quantity.format(Quantity.fromWire(row.reorderAt)) : "",
  );
  const [problem, setProblem] = useState<string>();
  const send = (reorderAt: null | string) => {
    void setThreshold({
      branchId,
      businessId,
      reorderAt,
      variantId: row.variantId,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const at = typed(level);
    if (at === null || at < 0n) {
      setProblem("Enter a level, such as 6.");
      return;
    }
    setProblem(undefined);
    send(at.toString());
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Reorder level</DialogTitle>
            <DialogDescription>
              {itemName(row)} shows as low at this branch once it is at or under
              this level.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-level`}>
              Low at how many {row.baseUnit}
            </FieldLabel>
            <Input
              placeholder="10"
              id={`${id}-level`}
              value={level}
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              className="sm:max-w-40"
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setLevel(event.target.value);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>
                Now: {amount(row.onHand, row.baseUnit)} on hand.
              </FieldDescription>
            )}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            {row.reorderAt ? (
              <Button
                type="button"
                variant="outline"
                disabled={state.isLoading}
                onClick={() => {
                  send(null);
                }}
              >
                No level
              </Button>
            ) : null}
            <Button type="submit" disabled={state.isLoading}>
              Save level
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Open {
  kind: "adjust" | "reorder";
  row: StockRow;
}

/**
 * UI-SPEC 4.2 item 84: what each branch holds, item by item, with what is
 * low. Cost and value show only to those who may see cost; the API leaves
 * them out for everyone else.
 */
export function StockOverview({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  const [typedSearch, setTypedSearch] = useState("");
  const [filter, setFilter] = useState<{
    after?: string;
    low?: "1";
    search?: string;
  }>({});
  const [dialog, setDialog] = useState<null | Open>(null);
  const found = useStockQuery(
    { branchId, businessId, ...filter },
    { skip: !branchId },
  );
  const rows = found.data?.stock ?? [];
  const costs = can(me.role, "cost.view");
  const adjusts = can(me.role, "stock.adjust") && me.status === "APPROVED";
  const receives = can(me.role, "stock.receive") && me.status === "APPROVED";
  const close = () => {
    setDialog(null);
  };
  const narrow = (
    change: (now: { low?: "1"; search?: string }) => typeof filter,
  ) => {
    const { after: _page, ...rest } = filter;
    setFilter(change(rest));
  };
  const search = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    narrow(({ search: _old, ...rest }) =>
      typedSearch.trim() ? { ...rest, search: typedSearch.trim() } : rest,
    );
  };
  const actions = (row: StockRow) =>
    adjusts ? (
      <div className="flex flex-wrap gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setDialog({ kind: "adjust", row });
          }}
        >
          Adjust
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setDialog({ kind: "reorder", row });
          }}
        >
          Reorder level
        </Button>
      </div>
    ) : null;
  const history = (row: StockRow) =>
    `${base}/movements?variantId=${row.variantId}`;

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="type-page-title">Stock</h1>
          <div className="flex flex-wrap gap-2">
            <ButtonLink variant="outline" href={`${base}/movements`}>
              Movements
            </ButtonLink>
            <ButtonLink variant="outline" href={`${base}/transfers`}>
              Transfers
            </ButtonLink>
            <ButtonLink variant="outline" href={`${base}/stocktakes`}>
              Stocktakes
            </ButtonLink>
            <ButtonLink variant="outline" href={`${base}/expiry`}>
              Expiry
            </ButtonLink>
            <ButtonLink variant="outline" href={`${base}/receipts`}>
              Receipts
            </ButtonLink>
            {receives ? (
              <ButtonLink href={`${base}/receipts/new`}>
                Receive stock
              </ButtonLink>
            ) : null}
          </div>
        </div>
        <p className="type-help max-w-prose">
          What is on hand at each branch, and what is running low. Every change
          is kept as a movement.
        </p>
      </div>
      <form
        onSubmit={search}
        className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end"
      >
        <BranchSelect
          open={open}
          value={branchId}
          onChange={(next) => {
            setPicked(next);
            narrow((rest) => rest);
          }}
        />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-search`}>Name or barcode</FieldLabel>
          <Input
            placeholder="Name or barcode"
            id={`${id}-search`}
            type="search"
            value={typedSearch}
            maxLength={120}
            onChange={(event) => {
              setTypedSearch(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {([undefined, "1"] as const).map((low) => (
          <Button
            key={low ?? "all"}
            size="sm"
            variant={filter.low === low ? "default" : "outline"}
            aria-pressed={filter.low === low}
            onClick={() => {
              narrow(({ low: _old, ...rest }) =>
                low ? { ...rest, low } : rest,
              );
            }}
          >
            {low ? "Low stock" : "Everything"}
          </Button>
        ))}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? filter.low
              ? "Nothing is low at this branch."
              : filter.search
                ? "Nothing matches. Try another name."
                : "Nothing is counted in stock yet. Add products first."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.variantId} className="grid gap-2 border-b pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={history(row)}
                    className="type-body min-w-0 font-semibold underline underline-offset-4 [overflow-wrap:anywhere]"
                  >
                    {itemName(row)}
                  </Link>
                  {row.low ? <Badge variant="warning">Low</Badge> : null}
                </div>
                <p className="type-body">
                  {amount(row.onHand, row.baseUnit)} on hand
                  {row.reorderAt
                    ? `, low at ${amount(row.reorderAt, row.baseUnit)}`
                    : ""}
                </p>
                {costs ? (
                  <p className="type-help">
                    {row.averageCost
                      ? `${cost(row.averageCost)} each on average`
                      : "Cost not known"}
                    {row.value
                      ? `, worth ${Money.format(Money.fromWire(row.value))}`
                      : ""}
                  </p>
                ) : null}
                {actions(row)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>On hand</TableHead>
                <TableHead>Low at</TableHead>
                {costs ? <TableHead>Average cost</TableHead> : null}
                {costs ? <TableHead>Value</TableHead> : null}
                {adjusts ? (
                  <TableHead>
                    <span className="sr-only">Change</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.variantId}>
                  <TableCell className="max-w-[40%]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={history(row)}
                        title={itemName(row)}
                        className="line-clamp-2 min-w-0 font-semibold whitespace-normal underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {itemName(row)}
                      </Link>
                      {row.low ? <Badge variant="warning">Low</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {amount(row.onHand, row.baseUnit)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.reorderAt ? amount(row.reorderAt, row.baseUnit) : ""}
                  </TableCell>
                  {costs ? (
                    <TableCell className="whitespace-nowrap">
                      {row.averageCost ? cost(row.averageCost) : "Not known"}
                    </TableCell>
                  ) : null}
                  {costs ? (
                    <TableCell className="whitespace-nowrap">
                      {row.value ? Money.format(Money.fromWire(row.value)) : ""}
                    </TableCell>
                  ) : null}
                  {adjusts ? <TableCell>{actions(row)}</TableCell> : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        after={filter.after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the first", more: "More items" }}
        onPage={(after) => {
          const { after: _old, ...rest } = filter;
          setFilter(after ? { ...rest, after } : rest);
        }}
      />
      {dialog?.kind === "adjust" ? (
        <Adjust
          branchId={branchId}
          businessId={businessId}
          row={dialog.row}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === "reorder" ? (
        <Reorder
          branchId={branchId}
          businessId={businessId}
          row={dialog.row}
          onClose={close}
        />
      ) : null}
    </section>
  );
}
