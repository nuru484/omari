"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  type MembershipView,
  Money,
  newId,
  type ProductRow,
  Quantity,
  type ReceiptView,
  unitExample,
} from "@omari/core";
import Link from "next/link";
import { dayWord } from "@/lib/day";
import { PackageCheck, Printer } from "lucide-react";
import { ListSkeleton } from "@/components/skeletons";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { DateField } from "@/components/ui/date-field";
import { type SubmitEvent, useId, useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { priceRange } from "@/components/catalogue/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { useProductQuery, useProductsQuery } from "@/redux/catalogue-api";
import {
  type ReceiptBody,
  useReceiptQuery,
  useReceiptsQuery,
  useReceiveStockMutation,
} from "@/redux/stock-api";

import { amount, BranchSelect, cost, itemName, useBranch } from "./shared";

/** UI-SPEC 4.2 item 86: what came in, newest first. */
export function Receipts({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { name, open } = useBranch(me, picked);
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useReceiptsQuery({
    businessId,
    ...(picked ? { branchId: picked } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.receipts ?? [];
  const receives = can(me, "stock.receive") && me.status === "APPROVED";
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="sr-only">Stock receipts</h1>
        {receives ? (
          <ButtonLink href={`${base}/receipts/new`}>Receive stock</ButtonLink>
        ) : null}
      </div>
      <div className="list-filters grid gap-3">
        <BranchSelect
          all
          open={open}
          value={picked}
          onChange={(next) => {
            setPicked(next);
            setAfter(undefined);
          }}
        />
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "No stock has been received yet."
            : undefined
        }
        skeleton={<PageBody of="stock/receipts" />}
      />
      <ul className="grid gap-3">
        {rows.map((row) => (
          <li key={row.id} className="list-line grid gap-1">
            <Link
              href={`${base}/receipts/${row.id}`}
              className="type-body font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
            >
              {row.supplier ?? "No supplier named"}
            </Link>
            <p className="type-help line-clamp-2 [overflow-wrap:anywhere]">
              {row.lines} {row.lines === 1 ? "line" : "lines"} at{" "}
              {name(row.branchId)}, {when(row.receivedAt)}
              {row.by ? `, by ${row.by}` : ""}
            </p>
          </li>
        ))}
      </ul>
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the newest", more: "Older receipts" }}
        onPage={setAfter}
      />
    </section>
  );
}

/** A receipt's lines: what came in, and what the branch holds after each. */
/** "Batch LOT-7, last day 12 Mar 2027" or "Batch LOT-7, does not expire". */
const batchLine = (batch: { expiresOn: null | string; number: string }) =>
  `Batch ${batch.number}, ${
    batch.expiresOn ? `last day ${dayWord(batch.expiresOn)}` : "does not expire"
  }`;

function Lines({ receipt }: { receipt: ReceiptView }) {
  const costs = receipt.lines.some((line) => "averageCost" in line);
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {receipt.lines.map((line) => (
          <li key={line.id} className="list-line grid gap-1">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {itemName(line)}
            </p>
            <p className="type-body [overflow-wrap:anywhere]">
              {amount(line.count, line.unit)}
              {line.cost
                ? ` at ${Money.format(Money.fromWire(line.cost))} each`
                : ", cost not given"}
            </p>
            {line.batch ? (
              <p className="type-help [overflow-wrap:anywhere]">
                {batchLine(line.batch)}
              </p>
            ) : null}
            <p className="type-help [overflow-wrap:anywhere]">
              Now {amount(line.onHand, line.baseUnit)} on hand
              {line.averageCost
                ? `, ${cost(line.averageCost)} each on average`
                : ""}
            </p>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Received</TableHead>
            <TableHead>Cost each</TableHead>
            <TableHead>On hand after</TableHead>
            {costs ? <TableHead>Average cost after</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {receipt.lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell className="max-w-[35%] whitespace-normal [overflow-wrap:anywhere]">
                {itemName(line)}
                {line.batch ? (
                  <span className="type-help block">
                    {batchLine(line.batch)}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {amount(line.count, line.unit)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {line.cost
                  ? Money.format(Money.fromWire(line.cost))
                  : "Not given"}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {amount(line.onHand, line.baseUnit)}
              </TableCell>
              {costs ? (
                <TableCell className="whitespace-nowrap">
                  {line.averageCost ? cost(line.averageCost) : "Not known"}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** UI-SPEC 4.2 item 86: one receipt as it was recorded. */
export function ReceiptRecord({
  me,
  receiptId,
}: {
  me: MembershipView;
  receiptId: string;
}) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const { name } = useBranch(me, "");
  const found = useReceiptQuery({ businessId, receiptId });
  const receipt = found.data;
  return (
    <section className="grid gap-4">
      <BackTo href={`${base}/receipts`} />
      {receipt ? (
        <div data-print-area="page" className="@container/main">
          <RecordPage
            icon={PackageCheck}
            title={receipt.supplier ?? "Stock received"}
            subtitle={when(receipt.receivedAt)}
            actions={
              <Button
                variant="outline"
                onClick={() => {
                  window.print();
                }}
              >
                <Printer aria-hidden />
                Print or save as PDF
              </Button>
            }
            facts={[
              ["Branch", name(receipt.branchId)],
              ["Received by", receipt.by],
              ["Note", receipt.note],
            ]}
          >
            <Part title="What came in">
              <Lines receipt={receipt} />
            </Part>
          </RecordPage>
        </div>
      ) : (
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="stock/receipts/:id" />}
        />
      )}
    </section>
  );
}

interface LineDraft {
  baseUnit: string;
  /** The batch's number, for a product that tracks batches. */
  batch: string;
  /** Cedis one of the unit cost, as typed. */
  cost: string;
  /** How many of the unit, as typed. */
  count: string;
  /** The batch's last day as YYYY-MM-DD; empty for goods that do not expire. */
  expiresOn: string;
  id: string;
  name: string;
  /** Whether the product keeps batches: then the line needs one. */
  tracksBatches: boolean;
  unit: { factor: string; id: string; name: string };
}

/** Finds a product, then one of the ways it is sold, to add to the receipt. */
function Picker({
  businessId,
  onClose,
  onPick,
}: {
  businessId: string;
  onClose: () => void;
  onPick: (
    line: Omit<LineDraft, "batch" | "cost" | "count" | "expiresOn" | "id">,
  ) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<null | ProductRow>(null);
  const found = useProductsQuery({ businessId, ...(search ? { search } : {}) });
  const product = useProductQuery(
    { businessId, productId: chosen?.id ?? "" },
    { skip: !chosen },
  );
  const rows = (found.data?.products ?? []).filter(
    (row) => row.kind === "STOCKED",
  );
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSearch(typed.trim());
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {chosen ? `How did ${chosen.name} come?` : "What came in?"}
          </DialogTitle>
          <DialogDescription>
            {chosen
              ? "Choose what you counted it in."
              : "Find the product by its name or barcode."}
          </DialogDescription>
        </DialogHeader>
        {chosen ? (
          <>
            <ListState
              error={product.error}
              loading={product.isLoading}
              onRetry={() => void product.refetch()}
              skeleton={<ListSkeleton bare rows={2} end="money" />}
            />
            <ul className="grid max-h-[50dvh] gap-2 overflow-y-auto">
              {(product.data?.variants ?? []).flatMap((variant) =>
                variant.units.map((unit) => (
                  <li key={unit.id}>
                    <Button
                      variant="outline"
                      className="h-auto w-full justify-start py-2 text-left whitespace-normal"
                      onClick={() => {
                        onPick({
                          baseUnit: variant.baseUnit,
                          name: variant.name
                            ? `${chosen.name}, ${variant.name}`
                            : chosen.name,
                          tracksBatches: product.data?.tracksBatches ?? false,
                          unit: {
                            factor: unit.factor,
                            id: unit.id,
                            name: unit.name,
                          },
                        });
                      }}
                    >
                      <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                        <span className="font-semibold">
                          {[variant.name, unit.name].filter(Boolean).join(", ")}
                        </span>
                        <span className="type-help font-normal">
                          {unitExample(unit, variant.baseUnit) ??
                            `1 ${variant.baseUnit}`}
                        </span>
                      </span>
                    </Button>
                  </li>
                )),
              )}
            </ul>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setChosen(null);
                }}
              >
                Another product
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <form onSubmit={submit} className="flex items-end gap-2">
              <Field className="min-w-0 flex-1">
                <FieldLabel htmlFor={`${id}-search`}>
                  Name or barcode
                </FieldLabel>
                <Input
                  placeholder="Name or barcode"
                  id={`${id}-search`}
                  type="search"
                  value={typed}
                  maxLength={120}
                  onChange={(event) => {
                    setTyped(event.target.value);
                  }}
                />
              </Field>
              <Button type="submit" variant="outline">
                Search
              </Button>
            </form>
            <ListState
              error={found.error}
              loading={found.isLoading}
              onRetry={() => void found.refetch()}
              empty={
                found.data && rows.length === 0
                  ? "No counted product matches."
                  : undefined
              }
              skeleton={<ListSkeleton bare rows={5} end="money" />}
            />
            <ul className="grid max-h-[45dvh] gap-2 overflow-y-auto">
              {rows.map((row) => (
                <li key={row.id}>
                  <Button
                    variant="outline"
                    className="h-auto w-full justify-start py-2 text-left whitespace-normal"
                    onClick={() => {
                      setChosen(row);
                    }}
                  >
                    <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                      <span className="font-semibold">{row.name}</span>
                      <span className="type-help font-normal">
                        {priceRange(row)}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                Close
              </DialogClose>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const read = <T,>(parse: (text: string) => T, text: string): null | T => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};

/**
 * UI-SPEC 4.2 item 86, the form: record what came in. After saving it shows
 * each line's new quantity and average cost (item 73's confirmation).
 */
export function ReceiveStock({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  const [receive, state] = useReceiveStockMutation();
  // One id for this form: sent twice, the receipt is kept once.
  const [receiptId] = useState(newId);
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [picking, setPicking] = useState(false);
  const [checked, setChecked] = useState(false);
  const saved = state.data;

  const problems = new Map<
    string,
    { batch?: string; cost?: string; count?: string }
  >();
  for (const line of lines) {
    const count = read(Quantity.parse, line.count);
    const each = line.cost.trim() === "" ? 0n : read(Money.parse, line.cost);
    const found = {
      ...(count === null || count <= 0n
        ? { count: "Enter how many, such as 3 or 0.5." }
        : {}),
      ...(each === null || each < 0n
        ? { cost: "Enter what one cost, such as 100.00, or leave it empty." }
        : {}),
      ...(line.tracksBatches && line.batch.trim() === ""
        ? { batch: "Enter the batch number printed on the goods." }
        : {}),
    };
    if (Object.keys(found).length > 0) problems.set(line.id, found);
  }
  const change = (lineId: string, with_: Partial<LineDraft>) => {
    setLines((now) =>
      now.map((line) => (line.id === lineId ? { ...line, ...with_ } : line)),
    );
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (lines.length === 0 || problems.size > 0 || !branchId) return;
    const body: ReceiptBody = {
      branchId,
      id: receiptId,
      lines: lines.map((line) => ({
        cost:
          line.cost.trim() === "" ? null : Money.toWire(Money.parse(line.cost)),
        count: Quantity.toWire(Quantity.parse(line.count)),
        id: line.id,
        unitId: line.unit.id,
        ...(line.tracksBatches
          ? {
              batch: {
                expiresOn: line.expiresOn || null,
                number: line.batch.trim(),
              },
            }
          : {}),
      })),
      note: note.trim() || null,
      supplier: supplier.trim() || null,
    };
    void receive({ body, businessId });
  };

  if (!can(me, "stock.receive"))
    return (
      <Alert variant="warning">
        <AlertDescription>
          Receiving stock is for the owner, managers and stock keepers.
        </AlertDescription>
      </Alert>
    );
  if (saved)
    return (
      <section className="grid gap-4">
        <Alert variant="success">
          <AlertTitle>Stock received</AlertTitle>
          <AlertDescription>
            {saved.lines.length} {saved.lines.length === 1 ? "line" : "lines"}{" "}
            recorded{saved.supplier ? ` from ${saved.supplier}` : ""}.
          </AlertDescription>
        </Alert>
        <Lines receipt={saved} />
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={base}>See your stock</ButtonLink>
          <ButtonLink variant="outline" href={`${base}/receipts`}>
            All receipts
          </ButtonLink>
        </div>
      </section>
    );

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <p className="type-help">
        <ButtonLink variant="link" size="sm" href={base}>
          Stock
        </ButtonLink>
      </p>
      <h1 className="type-page-title">Receive stock</h1>
      <ChangeError error={state.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <BranchSelect open={open} value={branchId} onChange={setPicked} />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-supplier`}>
            Who it came from (if you want)
          </FieldLabel>
          <Input
            placeholder="Kwame Mensah Wholesale"
            id={`${id}-supplier`}
            value={supplier}
            maxLength={120}
            autoComplete="off"
            onChange={(event) => {
              setSupplier(event.target.value);
            }}
          />
        </Field>
      </div>
      <section className="grid gap-3">
        <h2 className="type-section-title">What came in</h2>
        {lines.length === 0 ? (
          <p
            className={checked ? "type-body text-destructive" : "type-help"}
            role={checked ? "alert" : undefined}
          >
            {checked
              ? "Add at least one item that came in."
              : "Nothing added yet."}
          </p>
        ) : null}
        <ul className="grid gap-3">
          {lines.map((line) => {
            const wrong = checked ? problems.get(line.id) : undefined;
            const count = read(Quantity.parse, line.count);
            return (
              <li key={line.id} className="list-line grid gap-3">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {line.name}, {line.unit.name}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    className="min-w-0"
                    {...(wrong?.count ? { "data-invalid": true } : {})}
                  >
                    <FieldLabel htmlFor={`${id}-${line.id}-count`}>
                      How many {line.unit.name}
                    </FieldLabel>
                    <Input
                      placeholder="24"
                      id={`${id}-${line.id}-count`}
                      value={line.count}
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={12}
                      aria-invalid={wrong?.count ? true : undefined}
                      onChange={(event) => {
                        change(line.id, { count: event.target.value });
                      }}
                    />
                    {wrong?.count ? (
                      <FieldError>{wrong.count}</FieldError>
                    ) : count !== null && count > 0n ? (
                      <FieldDescription>
                        That is{" "}
                        {amount(
                          (
                            (count * BigInt(line.unit.factor) + 500n) /
                            1000n
                          ).toString(),
                          line.baseUnit,
                        )}
                        .
                      </FieldDescription>
                    ) : null}
                  </Field>
                  <Field
                    className="min-w-0"
                    {...(wrong?.cost ? { "data-invalid": true } : {})}
                  >
                    <FieldLabel htmlFor={`${id}-${line.id}-cost`}>
                      Cost of one {line.unit.name} (GHS)
                    </FieldLabel>
                    <Input
                      placeholder="8.50"
                      id={`${id}-${line.id}-cost`}
                      value={line.cost}
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={14}
                      aria-invalid={wrong?.cost ? true : undefined}
                      onChange={(event) => {
                        change(line.id, { cost: event.target.value });
                      }}
                    />
                    {wrong?.cost ? (
                      <FieldError>{wrong.cost}</FieldError>
                    ) : (
                      <FieldDescription>
                        Leave it empty if you do not know it.
                      </FieldDescription>
                    )}
                  </Field>
                </div>
                {line.tracksBatches ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      className="min-w-0"
                      {...(wrong?.batch ? { "data-invalid": true } : {})}
                    >
                      <FieldLabel htmlFor={`${id}-${line.id}-batch`}>
                        Batch number
                      </FieldLabel>
                      <Input
                        placeholder="B2411"
                        id={`${id}-${line.id}-batch`}
                        value={line.batch}
                        autoComplete="off"
                        maxLength={60}
                        aria-invalid={wrong?.batch ? true : undefined}
                        onChange={(event) => {
                          change(line.id, { batch: event.target.value });
                        }}
                      />
                      {wrong?.batch ? (
                        <FieldError>{wrong.batch}</FieldError>
                      ) : (
                        <FieldDescription>
                          As printed on the goods.
                        </FieldDescription>
                      )}
                    </Field>
                    <Field className="min-w-0">
                      <FieldLabel htmlFor={`${id}-${line.id}-expires`}>
                        Last day it may be sold
                      </FieldLabel>
                      <DateField
                        clearable
                        id={`${id}-${line.id}-expires`}
                        value={line.expiresOn}
                        onChange={(next) => {
                          change(line.id, { expiresOn: next });
                        }}
                      />
                      <FieldDescription>
                        Leave it empty if it does not expire.
                      </FieldDescription>
                    </Field>
                  </div>
                ) : null}
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setLines((now) =>
                        now.filter((held) => held.id !== line.id),
                      );
                    }}
                  >
                    Remove this line
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={lines.length >= 200}
            onClick={() => {
              setPicking(true);
            }}
          >
            {lines.length === 0 ? "Add an item" : "Add another item"}
          </Button>
        </div>
      </section>
      <Field className="sm:max-w-xl">
        <FieldLabel htmlFor={`${id}-note`}>Note (if you want)</FieldLabel>
        <Input
          placeholder="Delivered by the supplier this morning"
          id={`${id}-note`}
          value={note}
          maxLength={300}
          autoComplete="off"
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving" : "Save what came in"}
        </Button>
        <ButtonLink variant="outline" href={base}>
          Cancel
        </ButtonLink>
      </div>
      {picking ? (
        <Picker
          businessId={businessId}
          onClose={() => {
            setPicking(false);
          }}
          onPick={(picked_) => {
            setLines((now) => [
              ...now,
              {
                ...picked_,
                batch: "",
                cost: "",
                count: "",
                expiresOn: "",
                id: newId(),
              },
            ]);
            setPicking(false);
          }}
        />
      ) : null}
    </form>
  );
}
