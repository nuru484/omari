"use client";

import {
  can,
  DELIVERY_PAYMENT_WORDS,
  DELIVERY_PAYMENTS,
  type DeliveryPayment,
  type MembershipView,
  Money,
  newId,
  Quantity,
  type ReceiptView,
  type RestockRow,
  toBaseQuantity,
} from "@omari/core";
import { Minus, Plus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import {
  type ReactNode,
  type SubmitEvent,
  useId,
  useRef,
  useState,
} from "react";

import { BackTo } from "@/components/business/detail";
import { ChangeError, ListState } from "@/components/business/shared";
import { money, Thumb } from "@/components/catalogue/shared";
import { ListSkeleton } from "@/components/skeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import {
  Dialog,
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
import { SelectField } from "@/components/ui/select-field";
import { useDebounced } from "@/hooks/use-debounced";
import { cn } from "@/lib/utils";
import {
  type ReceiptBody,
  useLazyRestockQuery,
  useReceiveStockMutation,
  useRestockQuery,
  useSuppliersQuery,
} from "@/redux/stock-api";

import { amount, BranchSelect, todayInGhana, useBranch } from "./shared";
import { SupplierForm } from "./suppliers";

interface Line {
  batch: string;
  /** Cedis one of the unit cost, as typed. */
  cost: string;
  count: string;
  expiresOn: string;
  id: string;
  item: RestockRow;
  /** The new selling price, as typed; empty leaves it as it is. */
  price: string;
}

const parsed = <T extends bigint>(
  parse: (text: string) => T,
  text: string,
): null | T => {
  try {
    const value = parse(text.trim().replaceAll(",", ""));
    return value < 0n ? null : value;
  } catch {
    return null;
  }
};
const typedMoney = (text: string) => parsed(Money.parse, text);
const plain = (wire: string) =>
  Money.format(Money.fromWire(wire)).replace("GHS ", "").replaceAll(",", "");
const countOf = (line: Line) => parsed(Quantity.parse, line.count);
/** What a line cost altogether; null when its cost is not known. */
const costOf = (line: Line): Money | null => {
  const [count, each] = [countOf(line), typedMoney(line.cost)];
  return line.cost.trim() === "" || count === null || each === null
    ? null
    : Money.times(each, count);
};
function problemOf(line: Line): string | undefined {
  const count = countOf(line);
  if (count === null || count <= 0n) return "Enter how many, such as 3 or 0.5.";
  if (line.cost.trim() !== "" && typedMoney(line.cost) === null)
    return "Enter the cost in cedis, such as 100.00.";
  if (line.price.trim() !== "" && typedMoney(line.price) === null)
    return "Enter the selling price in cedis, such as 120.00.";
  if (line.item.tracksBatches && line.batch.trim() === "")
    return "Enter the batch number printed on the goods.";
  return undefined;
}

/** What can come in: one press adds it, each way it is packed on its own line. */
function Shelf({
  branchId,
  businessId,
  onPick,
  taken,
}: {
  branchId: string;
  businessId: string;
  onPick: (item: RestockRow) => void;
  /** How many of each are on the delivery, by unit. */
  taken: ReadonlyMap<string, string>;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const found = useRestockQuery(
    { branchId, businessId, ...(search ? { search } : {}) },
    { skip: !branchId },
  );
  const [scan] = useLazyRestockQuery();
  const enter = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = typed.trim();
    if (!code) return;
    void scan({ branchId, businessId, search: code }).then(({ data }) => {
      const [only] = data?.items ?? [];
      if (only && (data?.exact || data?.items.length === 1)) {
        onPick(only);
        setTyped("");
      }
      box.current?.focus();
    });
  };
  const items = found.data?.items ?? [];
  return (
    <section className="panel grid content-start gap-4 @[64rem]/main:max-h-[70dvh] @[64rem]/main:overflow-y-auto">
      <form onSubmit={enter}>
        <Field>
          <FieldLabel htmlFor={`${id}-search`}>
            Find an item, or scan its barcode
          </FieldLabel>
          <Input
            ref={box}
            id={`${id}-search`}
            type="search"
            placeholder="Milo 400g"
            autoComplete="off"
            maxLength={120}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
      </form>
      <ListState
        error={found.error}
        loading={found.isLoading || !branchId}
        onRetry={() => void found.refetch()}
        empty={
          found.data && items.length === 0
            ? "No counted product matches."
            : undefined
        }
        skeleton={<ListSkeleton bare rows={6} thumb="square" />}
      />
      <ul
        className={cn(
          "divide-y transition-opacity",
          found.isFetching && "opacity-70",
        )}
      >
        {items.map((item) => (
          <li key={item.unitId}>
            <button
              type="button"
              className="flex min-h-15 w-full min-w-0 cursor-pointer items-center gap-3 rounded-control py-2 text-left transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => {
                onPick(item);
              }}
            >
              <Thumb imageUrl={item.imageUrl} name={item.name} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span
                  className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]"
                  title={item.name}
                >
                  {item.name}
                </span>
                <span className="type-help [overflow-wrap:anywhere]">
                  {item.unit}
                  {item.factor === "1000"
                    ? ""
                    : ` of ${amount(item.factor, item.baseUnit)}`}
                  , {amount(item.onHand, item.baseUnit)} left
                  {item.lastCost ? `, last cost ${money(item.lastCost)}` : ""}
                </span>
              </span>
              {taken.get(item.unitId) ? (
                <span className="grid h-6 min-w-6 flex-none place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
                  {taken.get(item.unitId)}
                  <span className="sr-only"> on this delivery</span>
                </span>
              ) : (
                <Plus
                  aria-hidden
                  className="size-4.5 flex-none text-muted-foreground"
                />
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The last cost against this one, and what is made on each at the price asked. */
function Margin({ line }: { line: Line }) {
  const cost = line.cost.trim() ? typedMoney(line.cost) : null;
  const last = line.item.lastCost ? Money.fromWire(line.item.lastCost) : null;
  const price =
    line.price.trim() === ""
      ? Money.fromWire(line.item.price)
      : typedMoney(line.price);
  if (cost === null) return null;
  const moved = last === null ? null : cost - last;
  const made = price === null ? null : price - cost;
  const abs = (n: bigint) => Money.format(Money.of(n < 0n ? -n : n));
  return (
    <dl className="grid gap-1 rounded-control bg-muted px-4 py-3 text-sm">
      {moved !== null && last !== null ? (
        <div className="flex justify-between gap-4">
          <dt>Last time it cost {Money.format(last)}</dt>
          <dd className="font-medium tabular-nums">
            {moved === 0n
              ? "The same"
              : `${abs(moved)} ${moved > 0n ? "more" : "less"}`}
          </dd>
        </div>
      ) : null}
      {made !== null && price !== null ? (
        <div className="flex justify-between gap-4">
          <dt>
            {made < 0n ? "Lost on each" : "Made on each"} at{" "}
            {Money.format(price)}
          </dt>
          <dd
            className={cn(
              "font-medium tabular-nums",
              made < 0n && "text-destructive",
            )}
          >
            {abs(made)}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/** One line opened: how many, what it cost, and what it sells for from now on. */
function EditLine({
  line,
  onChange,
  onClose,
  onRemove,
  prices,
}: {
  line: Line;
  onChange: (with_: Partial<Line>) => void;
  onClose: () => void;
  onRemove: () => void;
  /** Whether this person may change selling prices. */
  prices: boolean;
}) {
  const id = useId();
  const { item } = line;
  const problem = problemOf(line);
  const count = countOf(line);
  const step = (by: bigint) => {
    const next = (count ?? 0n) + by;
    if (next > 0n)
      onChange({
        count: Quantity.format(Quantity.of(next)).replaceAll(",", ""),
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
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!problem) onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8 [overflow-wrap:anywhere]">
              {item.name}
            </DialogTitle>
            <DialogDescription>
              By the {item.unit}
              {item.factor === "1000"
                ? ""
                : `, which holds ${amount(item.factor, item.baseUnit)}`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[58dvh] gap-4 overflow-y-auto p-0.5">
            <Field>
              <FieldLabel htmlFor={`${id}-count`}>How many came</FieldLabel>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="size-12 p-0"
                  aria-label="One less"
                  disabled={(count ?? 0n) <= 1000n}
                  onClick={() => {
                    step(-1000n);
                  }}
                >
                  <Minus aria-hidden />
                </Button>
                <Input
                  id={`${id}-count`}
                  className="h-12 min-w-0 flex-1 text-center text-lg"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={12}
                  placeholder="1"
                  value={line.count}
                  onFocus={(event) => {
                    event.target.select();
                  }}
                  onChange={(event) => {
                    onChange({ count: event.target.value });
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="size-12 p-0"
                  aria-label="One more"
                  onClick={() => {
                    step(1000n);
                  }}
                >
                  <Plus aria-hidden />
                </Button>
              </div>
              {count !== null && count > 0n && item.factor !== "1000" ? (
                <FieldDescription>
                  That is{" "}
                  {amount(
                    Quantity.toWire(
                      toBaseQuantity(count, Quantity.fromWire(item.factor)),
                    ),
                    item.baseUnit,
                  )}
                  .
                </FieldDescription>
              ) : null}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field className="min-w-0">
                <FieldLabel htmlFor={`${id}-cost`}>
                  Cost of one (GHS)
                </FieldLabel>
                <Input
                  id={`${id}-cost`}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={14}
                  placeholder="Not known"
                  value={line.cost}
                  onChange={(event) => {
                    onChange({ cost: event.target.value });
                  }}
                />
              </Field>
              {prices ? (
                <Field className="min-w-0">
                  <FieldLabel htmlFor={`${id}-price`}>
                    New selling price (GHS)
                  </FieldLabel>
                  <Input
                    id={`${id}-price`}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={14}
                    placeholder={`${plain(item.price)} now`}
                    value={line.price}
                    onChange={(event) => {
                      onChange({ price: event.target.value });
                    }}
                  />
                  <FieldDescription>
                    Leave it empty to keep the price.
                  </FieldDescription>
                </Field>
              ) : null}
            </div>
            <Margin line={line} />
            {item.tracksBatches ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field className="min-w-0">
                  <FieldLabel htmlFor={`${id}-batch`}>Batch number</FieldLabel>
                  <Input
                    id={`${id}-batch`}
                    autoComplete="off"
                    maxLength={60}
                    placeholder="B2411"
                    value={line.batch}
                    onChange={(event) => {
                      onChange({ batch: event.target.value });
                    }}
                  />
                </Field>
                <Field className="min-w-0">
                  <FieldLabel htmlFor={`${id}-expires`}>
                    Last day it may be sold
                  </FieldLabel>
                  <DateField
                    clearable
                    id={`${id}-expires`}
                    value={line.expiresOn}
                    onChange={(expiresOn) => {
                      onChange({ expiresOn });
                    }}
                  />
                </Field>
              </div>
            ) : null}
            {problem ? <FieldError>{problem}</FieldError> : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="destructive-outline"
              onClick={onRemove}
            >
              Take it off
            </Button>
            <Button type="submit" disabled={problem !== undefined}>
              Done
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * UI-SPEC 4.2 item 86, the form: record what came in. Items on the left, one
 * press each; the delivery on the right as a list, a line opening to change
 * how many, what it cost and what it sells for.
 */
export function ReceiveStock({
  me,
  shown,
}: {
  me: MembershipView;
  /** What is shown once it is saved: each line's new stock and average cost. */
  shown: (receipt: ReceiptView) => ReactNode;
}) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  const suppliers = useSuppliersQuery({ businessId });
  const asked = useSearchParams().get("supplier") ?? "";
  const [supplierId, setSupplierId] = useState(asked);
  const [adding, setAdding] = useState(false);
  const [reference, setReference] = useState("");
  const [receivedOn, setReceivedOn] = useState(todayInGhana);
  const [note, setNote] = useState("");
  const [paid, setPaid] = useState("");
  const [paidBy, setPaidBy] = useState<DeliveryPayment>("CASH");
  const [lines, setLines] = useState<Line[]>([]);
  const [editing, setEditing] = useState<string>();
  const [checked, setChecked] = useState(false);
  // One id for this form: sent twice, the receipt is kept once.
  const [receiptId] = useState(newId);
  const [receive, state] = useReceiveStockMutation();
  const prices = can(me, "price.manage");

  if (!can(me, "stock.receive"))
    return (
      <Alert variant="warning">
        <AlertDescription>
          Receiving stock is for the owner, managers and stock keepers.
        </AlertDescription>
      </Alert>
    );
  if (state.data)
    return (
      <section className="grid gap-4">
        <Alert variant="success">
          <AlertTitle>Stock received</AlertTitle>
          <AlertDescription>
            {state.data.lines.length}{" "}
            {state.data.lines.length === 1 ? "item" : "items"} recorded
            {state.data.supplier ? ` from ${state.data.supplier}` : ""}.
          </AlertDescription>
        </Alert>
        {shown(state.data)}
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`${base}/receipts/${state.data.id}`}>
            Open the receipt
          </ButtonLink>
          <ButtonLink variant="outline" href={base}>
            See your stock
          </ButtonLink>
        </div>
      </section>
    );

  const edited = lines.find((line) => line.id === editing);
  const total = Money.sum(lines.map((line) => costOf(line) ?? Money.of(0n)));
  const unknown = lines.filter((line) => line.cost.trim() === "").length;
  const wrongPaid = paid.trim() !== "" && typedMoney(paid) === null;
  const add = (item: RestockRow) => {
    setLines((now) => {
      const held = now.find((line) => line.item.unitId === item.unitId);
      const count = held ? countOf(held) : null;
      // Goods in batches may come twice, as two batches.
      return held && count !== null && !item.tracksBatches
        ? now.map((line) =>
            line === held
              ? {
                  ...line,
                  count: Quantity.format(Quantity.of(count + 1000n)).replaceAll(
                    ",",
                    "",
                  ),
                }
              : line,
          )
        : [
            ...now,
            {
              batch: "",
              cost: item.lastCost ? plain(item.lastCost) : "",
              count: "1",
              expiresOn: "",
              id: newId(),
              item,
              price: "",
            },
          ];
    });
  };
  const save = () => {
    setChecked(true);
    const wrong = lines.find((line) => problemOf(line));
    if (wrong) setEditing(wrong.id);
    if (wrong || wrongPaid || lines.length === 0 || !branchId) return;
    const wire = (text: string) => {
      const value = text.trim() === "" ? null : typedMoney(text);
      return value === null ? null : Money.toWire(value);
    };
    const body: ReceiptBody = {
      branchId,
      id: receiptId,
      lines: lines.map((line) => ({
        cost: wire(line.cost),
        count: Quantity.toWire(countOf(line) ?? Quantity.of(0n)),
        id: line.id,
        price: prices ? wire(line.price) : null,
        unitId: line.item.unitId,
        ...(line.item.tracksBatches
          ? {
              batch: {
                expiresOn: line.expiresOn || null,
                number: line.batch.trim(),
              },
            }
          : {}),
      })),
      note: note.trim() || null,
      paid: wire(paid),
      paidBy: paid.trim() === "" ? null : paidBy,
      receivedOn,
      reference: reference.trim() || null,
      supplierId: supplierId || null,
    };
    void receive({ body, businessId });
  };

  return (
    <div className="grid min-w-0 gap-4">
      <BackTo href={`${base}/receipts`} />
      <h1 className="sr-only">Receive stock</h1>
      <section
        aria-label="The delivery"
        className="panel grid gap-4 @[40rem]/main:grid-cols-2 @[64rem]/main:grid-cols-4"
      >
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-supplier`}>Supplier</FieldLabel>
          <SelectField
            id={`${id}-supplier`}
            value={supplierId}
            onChange={setSupplierId}
          >
            <option value="">Not named</option>
            {(suppliers.data?.suppliers ?? []).map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </SelectField>
          <Button
            variant="link"
            size="sm"
            className="justify-self-start px-0"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add a new supplier
          </Button>
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-reference`}>
            Invoice or waybill number
          </FieldLabel>
          <Input
            id={`${id}-reference`}
            placeholder="INV-884"
            autoComplete="off"
            maxLength={60}
            value={reference}
            onChange={(event) => {
              setReference(event.target.value);
            }}
          />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-day`}>The day it came</FieldLabel>
          <DateField
            id={`${id}-day`}
            max={todayInGhana()}
            value={receivedOn}
            onChange={setReceivedOn}
          />
        </Field>
        <BranchSelect open={open} value={branchId} onChange={setPicked} />
      </section>

      <div className="grid min-w-0 items-start gap-4 @[64rem]/main:grid-cols-[minmax(0,1fr)_26rem]">
        <Shelf
          branchId={branchId}
          businessId={businessId}
          onPick={add}
          taken={new Map(lines.map((line) => [line.item.unitId, line.count]))}
        />
        <section
          aria-label="What came in"
          className="panel flex min-w-0 flex-col gap-4 @[64rem]/main:sticky @[64rem]/main:top-21 @[64rem]/main:max-h-[calc(100dvh-7rem)] @[64rem]/main:overflow-y-auto"
        >
          {lines.length === 0 ? (
            <p
              className={cn(
                "type-body py-6 text-center",
                checked ? "text-destructive" : "text-muted-foreground",
              )}
              role={checked ? "alert" : undefined}
            >
              {checked
                ? "Add at least one item that came in."
                : "Choose what came in."}
            </p>
          ) : (
            <ol aria-label="Items on this delivery" className="-mx-2 divide-y">
              {lines.map((line) => {
                const cost = costOf(line);
                const problem = checked ? problemOf(line) : undefined;
                const price = line.price.trim() ? typedMoney(line.price) : null;
                return (
                  <li key={line.id} className="flex items-stretch">
                    <button
                      type="button"
                      aria-label={`Change ${line.item.name}, ${line.count} ${line.item.unit}`}
                      className="grid min-h-12 min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-control px-2 py-2 text-left text-sm transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      onClick={() => {
                        setEditing(line.id);
                      }}
                    >
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">
                        {line.item.name}{" "}
                        <span className="text-muted-foreground tabular-nums">
                          x {line.count || "0"} {line.item.unit}
                        </span>
                      </span>
                      <span className="font-medium tabular-nums">
                        {cost === null ? "No cost" : Money.format(cost)}
                      </span>
                      {problem ? (
                        <span className="col-span-2 text-xs text-destructive">
                          {problem}
                        </span>
                      ) : price !== null ? (
                        <span className="type-help col-span-2">
                          Will sell at {Money.format(price)}, now{" "}
                          {money(line.item.price)}
                        </span>
                      ) : line.item.tracksBatches ? (
                        <span className="type-help col-span-2">
                          {line.batch.trim()
                            ? `Batch ${line.batch.trim()}`
                            : "Needs its batch number"}
                        </span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      aria-label={`Take off ${line.item.name}`}
                      className="grid w-11 flex-none cursor-pointer place-items-center rounded-control text-muted-foreground transition-surface outline-none hover:bg-destructive-tint hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      onClick={() => {
                        setLines((now) =>
                          now.filter((one) => one.id !== line.id),
                        );
                      }}
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="flex items-baseline justify-between gap-4 border-t border-dashed border-border-strong pt-3">
            <span className="grid gap-0.5">
              <span className="font-semibold">Total cost</span>
              {unknown > 0 ? (
                <span className="type-help">
                  {unknown} {unknown === 1 ? "item has" : "items have"} no cost
                </span>
              ) : null}
            </span>
            <span className="text-2xl font-semibold tabular-nums">
              {Money.format(total)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              className="min-w-0"
              {...(wrongPaid ? { "data-invalid": true } : {})}
            >
              <FieldLabel htmlFor={`${id}-paid`}>Paid now (GHS)</FieldLabel>
              <Input
                id={`${id}-paid`}
                inputMode="decimal"
                autoComplete="off"
                maxLength={14}
                placeholder={plain(Money.toWire(total))}
                value={paid}
                aria-invalid={wrongPaid ? true : undefined}
                onChange={(event) => {
                  setPaid(event.target.value);
                }}
              />
              {wrongPaid ? (
                <FieldError>Enter cedis, such as 500.00.</FieldError>
              ) : null}
            </Field>
            <Field className="min-w-0">
              <FieldLabel htmlFor={`${id}-by`}>How</FieldLabel>
              <SelectField
                id={`${id}-by`}
                value={paidBy}
                onChange={(next) => {
                  setPaidBy(next as DeliveryPayment);
                }}
              >
                {DELIVERY_PAYMENTS.map((one) => (
                  <option key={one} value={one}>
                    {DELIVERY_PAYMENT_WORDS[one]}
                  </option>
                ))}
              </SelectField>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note (if you want)</FieldLabel>
            <Input
              id={`${id}-note`}
              placeholder="Two cartons were wet"
              autoComplete="off"
              maxLength={300}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
          <ChangeError error={state.error} />
          <Button
            className="min-h-14 text-base"
            disabled={state.isLoading}
            onClick={save}
          >
            {state.isLoading ? "Saving" : "Save what came in"}
          </Button>
        </section>
      </div>

      {edited ? (
        <EditLine
          line={edited}
          prices={prices}
          onChange={(with_) => {
            setLines((now) =>
              now.map((line) =>
                line.id === edited.id ? { ...line, ...with_ } : line,
              ),
            );
          }}
          onClose={() => {
            setEditing(undefined);
          }}
          onRemove={() => {
            setEditing(undefined);
            setLines((now) => now.filter((line) => line.id !== edited.id));
          }}
        />
      ) : null}
      {adding ? (
        <SupplierForm
          businessId={businessId}
          onClose={() => {
            setAdding(false);
          }}
          onSaved={(one) => {
            setSupplierId(one.id);
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}
