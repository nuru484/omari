"use client";

import {
  can,
  type CustomerRow,
  type MembershipView,
  methodWord,
  Money,
  newId,
  paidNow,
  Quantity,
  type SellableRow,
  type WebSaleDone,
  type WebSaleWire,
  zCustomerEdit,
} from "@omari/core";
import {
  ArrowLeft,
  Banknote,
  CircleCheck,
  HandCoins,
  Landmark,
  LayoutGrid,
  List,
  type LucideIcon,
  Maximize2,
  Minus,
  Plus,
  QrCode,
  UserRound,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type SubmitEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ChangeError,
  ConfirmButton,
  ListState,
} from "@/components/business/shared";
import { money, Thumb } from "@/components/catalogue/shared";
import { CustomerFields, owesWords } from "@/components/customers/customers";
import { Picture } from "@/components/picture";
import { ListSkeleton } from "@/components/skeletons";
import {
  amount as stockAmount,
  BranchSelect,
  useBranch,
} from "@/components/stock/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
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
import { useDebounced } from "@/hooks/use-debounced";
import { shownError } from "@/lib/api-error";
import { qrPath } from "@omari/paper/qr";
import { cn } from "@/lib/utils";
import {
  useAddCustomerMutation,
  useCustomersQuery,
} from "@/redux/customers-api";
import {
  useCancelWaitingSaleMutation,
  useLazySellableQuery,
  useQuoteSaleQuery,
  useSalePaymentQuery,
  useSellableQuery,
  useSellMutation,
} from "@/redux/sales-api";

type Way = "CASH" | "CREDIT" | "EXTERNAL" | "QR";
type Tender = WebSaleWire["tenders"][number];

interface BasketLine {
  /** As typed. */
  count: string;
  /** Cedis off the line, as typed. */
  discount: string;
  id: string;
  item: SellableRow;
}

const read = <T extends bigint>(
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
const countOf = (line: BasketLine) => read(Quantity.parse, line.count);
const discountOf = (line: BasketLine) =>
  line.discount.trim() === "" ? Money.of(0n) : read(Money.parse, line.discount);
/** What is wrong with a line as it stands; nothing when it can be sold. */
function lineProblem(line: BasketLine): string | undefined {
  const count = countOf(line);
  if (count === null || count <= 0n) return "Enter how many, such as 2 or 0.5.";
  const discount = discountOf(line);
  if (discount === null) return "Enter the discount in cedis, such as 5.00.";
  if (discount > Money.times(Money.fromWire(line.item.price), count))
    return "The discount is more than the line.";
  return undefined;
}

const leftWord = (item: SellableRow) =>
  item.onHand === null
    ? item.unit
    : `${item.unit}, ${stockAmount(item.onHand, item.baseUnit)} left`;

const VIEW = "omari.sell.view";
const viewers = new Set<() => void>();
const heardView = (heard: () => void) => {
  viewers.add(heard);
  return () => {
    viewers.delete(heard);
  };
};
/** Pictures or a list: this browser keeps the choice where it can. */
const isList = () => {
  try {
    return localStorage.getItem(VIEW) === "list";
  } catch {
    return false;
  }
};
const chooseView = (view: "list" | "tiles") => {
  try {
    localStorage.setItem(VIEW, view);
  } catch {
    // It cannot be kept here: the pictures stay.
  }
  for (const heard of viewers) heard();
};

/** How many of a thing are in the sale already. */
function InSale({ count }: { count: string | undefined }) {
  return count ? (
    <span className="grid h-6 min-w-6 flex-none place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
      {count}
      <span className="sr-only"> in the sale</span>
    </span>
  ) : null;
}

/** A thing's picture: pressed, it is shown large. One with none is only its initials. */
function Look({
  className,
  item,
  onOpen,
}: {
  className: string;
  item: SellableRow;
  onOpen: (item: SellableRow) => void;
}) {
  const face = (
    <Thumb imageUrl={item.imageUrl} name={item.name} className={className} />
  );
  return item.imageUrl ? (
    <button
      type="button"
      aria-label={`See ${item.name} larger`}
      className="flex-none cursor-zoom-in rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => {
        onOpen(item);
      }}
    >
      {face}
    </button>
  ) : (
    face
  );
}

/** What is on sale at the branch. Typing narrows it; a scanned barcode adds straight away. */
function Shelf({
  branchId,
  businessId,
  inSale,
  onPick,
}: {
  branchId: string;
  businessId: string;
  /** How many of each are in the sale, by unit. */
  inSale: ReadonlyMap<string, string>;
  onPick: (item: SellableRow) => void;
}) {
  const id = useId();
  const asList = useSyncExternalStore(heardView, isList, () => false);
  const [looking, setLooking] = useState<SellableRow>();
  const box = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const found = useSellableQuery(
    { branchId, businessId, ...(search ? { search } : {}) },
    { skip: !branchId },
  );
  const [scan] = useLazySellableQuery();
  const [missing, setMissing] = useState<string>();
  const enter = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = typed.trim();
    if (!code) return;
    // A scanner is faster than the list: what it read is asked for itself.
    void scan({ branchId, businessId, search: code }).then(({ data }) => {
      const [only] = data?.items ?? [];
      if (only && (data?.exact || data?.items.length === 1)) {
        onPick(only);
        setTyped("");
        setMissing(undefined);
      } else if (data?.items.length === 0) setMissing(code);
      box.current?.focus();
    });
  };
  const items = found.data?.items ?? [];
  return (
    <section className="panel grid content-start gap-4 @[64rem]/main:max-h-[calc(100dvh-11.5rem)] @[64rem]/main:overflow-y-auto">
      <form onSubmit={enter} className="flex items-start gap-2">
        <Field className="min-w-0 flex-1">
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
              setMissing(undefined);
            }}
          />
          {missing ? (
            <FieldError>Nothing on sale matches {missing}.</FieldError>
          ) : null}
        </Field>
        <div role="group" aria-label="Show items as" className="mt-7 flex">
          {(
            [
              ["tiles", LayoutGrid, "Pictures"],
              ["list", List, "List"],
            ] as const
          ).map(([view, Icon, label]) => (
            <Button
              key={view}
              type="button"
              variant={asList === (view === "list") ? "default" : "ghost"}
              className="size-11 p-0"
              aria-label={label}
              title={label}
              aria-pressed={asList === (view === "list")}
              onClick={() => {
                chooseView(view);
              }}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
      </form>
      <ListState
        error={found.error}
        loading={found.isLoading || !branchId}
        onRetry={() => void found.refetch()}
        empty={
          found.data && items.length === 0
            ? search
              ? "Nothing on sale matches."
              : "You have nothing to sell yet. Add your products first."
            : undefined
        }
        skeleton={<ListSkeleton bare rows={6} thumb="square" end="money" />}
      />
      {items.length > 0 ? (
        <div
          className={cn("transition-opacity", found.isFetching && "opacity-70")}
        >
          {asList ? (
            <ul className="grid divide-y">
              {items.map((item) => (
                <li
                  key={item.unitId}
                  className="flex min-w-0 items-center gap-3"
                >
                  <Look item={item} onOpen={setLooking} className="size-12" />
                  <button
                    type="button"
                    className="flex min-h-15 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-left transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    onClick={() => {
                      onPick(item);
                    }}
                  >
                    {/* The price has a line of its own: a long name never squeezes it. */}
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span
                        className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]"
                        title={item.name}
                      >
                        {item.name}
                      </span>
                      <span className="flex min-w-0 items-baseline justify-between gap-3">
                        <span className="type-help truncate">
                          {leftWord(item)}
                        </span>
                        <span className="flex-none text-sm font-semibold tabular-nums">
                          {money(item.price)}
                        </span>
                      </span>
                    </span>
                  </button>
                  <InSale count={inSale.get(item.unitId)} />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="grid grid-cols-2 gap-2.5 @[34rem]/main:grid-cols-3 @[64rem]/main:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]">
              {items.map((item) => (
                <li key={item.unitId} className="relative min-w-0">
                  <button
                    type="button"
                    className="grid h-full w-full cursor-pointer content-start overflow-hidden rounded-control border text-left transition-surface outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
                    onClick={() => {
                      onPick(item);
                    }}
                  >
                    <Thumb
                      imageUrl={item.imageUrl}
                      name={item.name}
                      className="aspect-[4/3] size-auto w-full rounded-none text-2xl"
                    />
                    <span className="grid gap-1 p-2.5">
                      {/* Two lines are held for every name, so the prices line up. */}
                      <span
                        className="line-clamp-2 min-h-[2lh] text-sm leading-snug font-medium [overflow-wrap:anywhere]"
                        title={item.name}
                      >
                        {item.name}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        {money(item.price)}
                      </span>
                      <span className="type-help truncate">
                        {leftWord(item)}
                      </span>
                    </span>
                  </button>
                  {item.imageUrl ? (
                    <button
                      type="button"
                      aria-label={`See ${item.name} larger`}
                      className="absolute top-1 right-1 grid size-11 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        setLooking(item);
                      }}
                    >
                      <span className="grid size-8 place-items-center rounded-full bg-black/60 text-white">
                        <Maximize2 aria-hidden className="size-4" />
                      </span>
                    </button>
                  ) : null}
                  <span className="pointer-events-none absolute top-2 left-2">
                    <InSale count={inSale.get(item.unitId)} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {looking ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setLooking(undefined);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="pr-8 [overflow-wrap:anywhere]">
                {looking.name}
              </DialogTitle>
              <DialogDescription>
                {money(looking.price)} a {looking.unit}. {leftWord(looking)}
              </DialogDescription>
            </DialogHeader>
            <Picture
              url={looking.imageUrl}
              alt={looking.name}
              className="max-h-[55dvh] w-full rounded-control bg-muted object-contain"
              fallback={
                <Thumb
                  imageUrl={null}
                  name={looking.name}
                  className="aspect-[4/3] size-auto w-full text-5xl"
                />
              }
            />
            <DialogFooter>
              <Button
                onClick={() => {
                  onPick(looking);
                  setLooking(undefined);
                }}
              >
                Add to the sale
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

/** Whoever is buying: found by name or number, or added here. */
export function PickCustomer({
  businessId,
  mayAdd,
  onClose,
  onPick,
}: {
  businessId: string;
  mayAdd: boolean;
  onClose: () => void;
  onPick: (customer: { balance?: string; id: string; name: string }) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const found = useCustomersQuery({
    businessId,
    ...(search ? { search } : {}),
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [checked, setChecked] = useState(false);
  const [customerId] = useState(newId);
  const [add, state] = useAddCustomerMutation();
  const checkedDetails = zCustomerEdit.safeParse({ name, phone });
  const wrong = (field: string) =>
    checked &&
    checkedDetails.error?.issues.some((issue) => issue.path[0] === field);
  const save = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (!checkedDetails.success) return;
    void add({
      businessId,
      id: customerId,
      ...checkedDetails.data,
    }).then((result) => {
      if (result.data) onPick(result.data.customer);
    });
  };
  const rows: CustomerRow[] = found.data?.customers ?? [];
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
            {adding ? "Add a customer" : "Who is buying?"}
          </DialogTitle>
          <DialogDescription>
            {adding
              ? "Their number is how you find them next time."
              : "Find them by name or number."}
          </DialogDescription>
        </DialogHeader>
        {adding ? (
          <form onSubmit={save} noValidate className="grid gap-4">
            <ChangeError error={state.error} />
            <CustomerFields
              id={id}
              name={name}
              phone={phone}
              onName={setName}
              onPhone={setPhone}
              problems={{
                ...(wrong("name") ? { name: "Enter their name." } : {}),
                ...(wrong("phone")
                  ? { phone: "Enter a Ghanaian number, such as 024 123 4567." }
                  : {}),
              }}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAdding(false);
                }}
              >
                Back
              </Button>
              <Button type="submit" disabled={state.isLoading}>
                {state.isLoading ? "Adding" : "Add customer"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <Input
              type="search"
              aria-label="Name or number"
              placeholder="Ama, or 024 123 4567"
              autoComplete="off"
              maxLength={120}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            <ListState
              error={found.error}
              loading={found.isLoading}
              onRetry={() => void found.refetch()}
              empty={
                found.data && rows.length === 0 ? "Nobody matches." : undefined
              }
              skeleton={<ListSkeleton bare rows={4} />}
            />
            <ul className="grid max-h-[42dvh] gap-2 overflow-y-auto p-0.5">
              {rows.map((row) => (
                <li key={row.id}>
                  <Button
                    variant="outline"
                    className="h-auto w-full justify-start py-2 text-left whitespace-normal"
                    onClick={() => {
                      onPick(row);
                    }}
                  >
                    <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                      <span className="font-semibold">{row.name}</span>
                      <span className="type-help font-normal">
                        {owesWords(row.balance)}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            {mayAdd ? (
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAdding(true);
                    // What was typed is most likely the start of who they are.
                    if (/\d{3}/.test(typed)) setPhone(typed);
                    else setName(typed);
                  }}
                >
                  Add a new customer
                </Button>
              </DialogFooter>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** One line opened: how many, and what is taken off it. */
function EditLine({
  line,
  onChange,
  onClose,
  onRemove,
  problem,
}: {
  line: BasketLine;
  onChange: (with_: Partial<BasketLine>) => void;
  onClose: () => void;
  onRemove: () => void;
  problem: string | undefined;
}) {
  const id = useId();
  const step = (by: bigint) => {
    const next = (countOf(line) ?? 0n) + by;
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
              {line.item.name}
            </DialogTitle>
            <DialogDescription>
              {money(line.item.price)} a {line.item.unit}
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-count`}>How many</FieldLabel>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="size-12 p-0"
                aria-label="One less"
                disabled={(countOf(line) ?? 0n) <= 1000n}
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
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-discount`}>
              Discount on this line (GHS)
            </FieldLabel>
            <Input
              id={`${id}-discount`}
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              placeholder="0.00"
              value={line.discount}
              onChange={(event) => {
                onChange({ discount: event.target.value });
              }}
            />
          </Field>
          {problem ? <FieldError>{problem}</FieldError> : null}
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

/** A mobile money sale waiting for its customer: the QR, the code, and what becomes of it. */
function Waiting({
  businessId,
  done,
  onNew,
  total,
}: {
  businessId: string;
  done: WebSaleDone;
  onNew: () => void;
  total: string;
}) {
  const [settled, setSettled] = useState(false);
  const found = useSalePaymentQuery(
    { businessId, saleId: done.id },
    { pollingInterval: settled ? 0 : 2500 },
  );
  const [cancel] = useCancelWaitingSaleMutation();
  const state = found.data?.state;
  if (!settled && (state === "PAID" || state === "EXPIRED")) setSettled(true);
  if (state === "PAID")
    return (
      <Finished
        done={done}
        businessId={businessId}
        onNew={onNew}
        total={total}
      />
    );
  if (state === "EXPIRED")
    return (
      <section className="panel mx-auto grid w-full max-w-lg justify-items-center gap-4 text-center">
        <h1 className="type-page-title">Not paid</h1>
        <p className="type-body">
          Sale {done.number} ended with nothing paid. Its items are back on
          sale.
        </p>
        {(found.data?.giveBack ?? []).map((tender) => (
          <Alert key={tender.method} variant="warning" className="text-left">
            <AlertDescription>
              {tender.method === "CREDIT"
                ? `Nothing was put on credit: the ${money(tender.amount)} was not charged.`
                : `Give the customer back ${money(tender.amount)} (${methodWord(tender.method).toLowerCase()}).`}
            </AlertDescription>
          </Alert>
        ))}
        <Button onClick={onNew}>New sale</Button>
      </section>
    );
  const qr = qrPath(`${window.location.origin}/pay/${done.pay?.token ?? ""}`);
  return (
    <section className="panel mx-auto grid w-full max-w-lg justify-items-center gap-4 text-center">
      <div className="grid gap-1">
        <h1 className="type-section-title">Waiting for payment</h1>
        <p className="text-3xl font-semibold tabular-nums">{money(total)}</p>
      </div>
      <p role="status" className="type-body max-w-prose">
        {state === "WAITING"
          ? "Checking this payment. Do not hand over goods yet."
          : state === "FAILED"
            ? "The payment did not go through. They can try again."
            : "The customer scans this with their phone and approves the payment."}
      </p>
      <svg
        role="img"
        aria-label="QR code the customer scans to pay"
        viewBox={`-4 -4 ${String(qr.size + 8)} ${String(qr.size + 8)}`}
        shapeRendering="crispEdges"
        className="size-64 max-w-full rounded-control border bg-white"
      >
        <path d={qr.path} fill="#000" />
      </svg>
      {found.data?.ussd && done.pay?.code ? (
        <p className="type-body">
          Or dial <strong>{found.data.ussd.dial}</strong>, shop{" "}
          <strong>{found.data.ussd.shopCode}</strong>, sale{" "}
          <strong>{done.pay.code}</strong>
        </p>
      ) : null}
      <p className="type-help">Sale {done.number}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <ConfirmButton
          variant="destructive-outline"
          title="Cancel this sale?"
          ask="The customer can no longer pay it, and the items go back on sale. Anything you were handed for it goes back to the customer."
          confirmLabel="Cancel the sale"
          onConfirm={async () => {
            const { error } = await cancel({ businessId, saleId: done.id });
            if (!error) void found.refetch();
            return error;
          }}
        >
          Cancel the sale
        </ConfirmButton>
        <Button variant="outline" onClick={onNew}>
          Start another sale
        </Button>
      </div>
    </section>
  );
}

function Finished({
  businessId,
  done,
  onNew,
  total,
}: {
  businessId: string;
  done: WebSaleDone;
  onNew: () => void;
  total: string;
}) {
  return (
    <section
      role="status"
      className="panel mx-auto grid w-full max-w-lg justify-items-center gap-4 text-center"
    >
      <CircleCheck aria-hidden className="size-14 text-success" />
      <div className="grid gap-1">
        <h1 className="type-section-title">Sale recorded</h1>
        <p className="text-3xl font-semibold tabular-nums">{money(total)}</p>
        <p className="type-help">Sale {done.number}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button autoFocus onClick={onNew}>
          New sale
        </Button>
        <ButtonLink
          variant="outline"
          href={`/app/b/${businessId}/sales/${done.id}`}
        >
          Receipt and details
        </ButtonLink>
      </div>
    </section>
  );
}

const WAYS: { icon: LucideIcon; label: string; way: Way }[] = [
  { icon: Banknote, label: "Cash", way: "CASH" },
  { icon: QrCode, label: "Mobile money", way: "QR" },
  { icon: HandCoins, label: "Credit", way: "CREDIT" },
  { icon: Landmark, label: "Transfer", way: "EXTERNAL" },
];

/**
 * Selling in a browser, as on the phone: what is sold on the left, the
 * basket and how it is paid on the right. The server says what it comes to.
 */
export function Sell({ me }: { me: MembershipView }) {
  // A new key is a new sale: everything typed goes, and it gets a new id.
  const [turn, setTurn] = useState(0);
  const [picked, setPicked] = useState("");
  const { branchId, open } = useBranch(me, picked);
  if (!can(me, "sale.create"))
    return (
      <Alert variant="warning">
        <AlertDescription>
          Selling is for the owner, managers and cashiers.
        </AlertDescription>
      </Alert>
    );
  return (
    <Counter
      key={`${String(turn)}-${branchId}`}
      me={me}
      branchId={branchId}
      branches={
        open.length > 1 ? (
          <BranchSelect open={open} value={branchId} onChange={setPicked} />
        ) : null
      }
      onNew={() => {
        setTurn((n) => n + 1);
      }}
    />
  );
}

function Counter({
  branches,
  branchId,
  me,
  onNew,
}: {
  branches: ReactNode;
  branchId: string;
  me: MembershipView;
  onNew: () => void;
}) {
  const id = useId();
  const { businessId } = me;
  const [saleId] = useState(newId);
  const [lines, setLines] = useState<BasketLine[]>([]);
  const [justAmount, setJustAmount] = useState(false);
  const [typedAmount, setTypedAmount] = useState("");
  const [note, setNote] = useState("");
  const [customer, setCustomer] = useState<{ id: string; name: string }>();
  const [choosing, setChoosing] = useState(false);
  /** The line whose count and discount are being changed. */
  const [editing, setEditing] = useState<string>();
  const [paying, setPaying] = useState(false);
  const [way, setWay] = useState<Way>("CASH");
  /** What this payment is, as typed; empty is all that is left. */
  const [given, setGiven] = useState("");
  const [reference, setReference] = useState("");
  /** Parts already taken, before the last. */
  const [paid, setPaid] = useState<Tender[]>([]);
  const [problem, setProblem] = useState<string>();
  const [sell, state] = useSellMutation();

  const amountOnly = read(Money.parse, typedAmount);
  const wrong = lines.map(lineProblem);
  const ready = justAmount
    ? amountOnly !== null && amountOnly > 0n
    : lines.length > 0 && wrong.every((one) => one === undefined);
  const basket = {
    amount: justAmount && amountOnly ? Money.toWire(amountOnly) : null,
    branchId,
    lines: justAmount
      ? []
      : lines.map((line) => ({
          count: Quantity.toWire(countOf(line) ?? Quantity.of(0n)),
          discount: Money.toWire(discountOf(line) ?? Money.of(0n)),
          id: line.id,
          unitId: line.item.unitId,
        })),
  };
  const asked = JSON.stringify(basket);
  const settledBasket = useDebounced(asked, 200);
  const quote = useQuoteSaleQuery(
    { basket: JSON.parse(settledBasket) as typeof basket, businessId },
    {
      refetchOnMountOrArgChange: true,
      skip: !ready || asked !== settledBasket,
    },
  );
  // Only an answer to the basket as it stands may be charged.
  const total =
    ready && asked === settledBasket && !quote.isFetching && quote.data
      ? Money.fromWire(quote.data.total)
      : null;
  const taken = Money.sum(paid.map((one) => Money.fromWire(one.amount)));
  const due =
    total === null ? null : Money.of(total > taken ? total - taken : 0n);

  // A basket changed after part was paid starts its payment again.
  const [paidFor, setPaidFor] = useState(asked);
  if (paid.length > 0 && asked !== paidFor) setPaid([]);

  const add = (item: SellableRow) => {
    setLines((now) => {
      const held = now.find((line) => line.item.unitId === item.unitId);
      const count = held ? countOf(held) : null;
      return held && count !== null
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
        : [...now, { count: "1", discount: "", id: newId(), item }];
    });
  };
  const edit = (lineId: string, with_: Partial<BasketLine>) => {
    setLines((now) =>
      now.map((line) => (line.id === lineId ? { ...line, ...with_ } : line)),
    );
  };
  const send = (tenders: Tender[]) => {
    if (total === null) return;
    void sell({
      businessId,
      sale: {
        ...basket,
        customerId: customer?.id ?? null,
        id: saleId,
        note: justAmount ? note.trim() || null : null,
        tenders,
        total: Money.toWire(total),
      },
    }).then((result) => {
      if (result.error && shownError(result.error).code === "AMOUNT_MISMATCH")
        void quote.refetch();
    });
  };
  const typedNow = given.trim() === "" ? null : read(Money.parse, given);
  /** What is left once what was typed is taken: it goes on their credit. */
  const short =
    due !== null && typedNow !== null && typedNow > 0n
      ? paidNow(typedNow, due).onCredit
      : Money.of(0n);
  const mayCredit = can(me, "credit.give");
  const pay = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    take(false);
  };
  /** Takes what was typed. What is short goes on credit, unless it is to be paid another way. */
  const take = (another: boolean) => {
    if (total === null || due === null) return;
    setProblem(undefined);
    if (total === 0n) {
      send([]);
      return;
    }
    const received = given.trim() === "" ? due : typedNow;
    if (received === null || received === 0n) {
      setProblem("Enter an amount in cedis, such as 50 or 49.50.");
      return;
    }
    const { onCredit, taken: part } = paidNow(received, due);
    const later = onCredit > 0n && way !== "CREDIT" && mayCredit && !another;
    if ((way === "CREDIT" || later) && !customer) {
      setProblem(
        later
          ? `Choose who is buying: the ${Money.format(onCredit)} left goes on their credit.`
          : "Choose who is buying: credit is written to their name.",
      );
      setChoosing(true);
      return;
    }
    const tender: Tender = {
      amount: Money.toWire(part),
      id: newId(),
      method: way,
      reference: way === "EXTERNAL" ? reference.trim() || null : null,
    };
    if (paid.length + (onCredit > 0n ? 2 : 1) > 5) {
      setProblem("A sale can be paid in at most five parts.");
      return;
    }
    if (onCredit > 0n && !later) {
      setPaidFor(asked);
      setPaid([...paid, tender]);
      setGiven("");
      setReference("");
      return;
    }
    send([
      ...paid,
      tender,
      ...(later
        ? [
            {
              amount: Money.toWire(onCredit),
              id: newId(),
              method: "CREDIT" as const,
              reference: null,
            },
          ]
        : []),
    ]);
  };

  if (state.data)
    return state.data.pay ? (
      <Waiting
        businessId={businessId}
        done={state.data}
        total={quote.data?.total ?? "0"}
        onNew={onNew}
      />
    ) : (
      <Finished
        businessId={businessId}
        done={state.data}
        total={quote.data?.total ?? "0"}
        onNew={onNew}
      />
    );

  const edited = lines.find((line) => line.id === editing);
  const ways = WAYS.filter(
    (one) =>
      (one.way !== "CREDIT" || can(me, "credit.give")) &&
      (one.way !== "QR" ||
        (can(me, "sale.collect_digital") &&
          !paid.some((part) => part.method === "QR"))),
  );
  return (
    <div className="grid min-w-0 gap-4">
      <h1 className="sr-only">Sell</h1>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="What is sold">
          {[
            [false, "Items"],
            [true, "Just an amount"],
          ].map(([value, label]) => (
            <Button
              key={String(label)}
              size="sm"
              variant={justAmount === value ? "default" : "outline"}
              aria-pressed={justAmount === value}
              onClick={() => {
                setJustAmount(value === true);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="w-full @[40rem]/main:w-64">{branches}</div>
      </div>
      <div className="grid min-w-0 items-start gap-4 @[64rem]/main:grid-cols-[minmax(0,1fr)_25rem]">
        {justAmount ? (
          <section className="panel grid content-start gap-4">
            <Field>
              <FieldLabel htmlFor={`${id}-amount`}>Amount (GHS)</FieldLabel>
              <Input
                id={`${id}-amount`}
                inputMode="decimal"
                autoComplete="off"
                placeholder="50.00"
                maxLength={14}
                value={typedAmount}
                aria-invalid={
                  typedAmount.trim() !== "" && !ready ? true : undefined
                }
                onChange={(event) => {
                  setTypedAmount(event.target.value);
                }}
              />
              {typedAmount.trim() !== "" && !ready ? (
                <FieldError>
                  Enter an amount in cedis, such as 50 or 49.50.
                </FieldError>
              ) : (
                <FieldDescription>
                  Takes nothing from stock. You can say what was sold later.
                </FieldDescription>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-note`}>
                What it was for (if you want)
              </FieldLabel>
              <Input
                id={`${id}-note`}
                placeholder="Two crates of eggs"
                maxLength={200}
                autoComplete="off"
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            </Field>
          </section>
        ) : (
          <div className="grid min-w-0 gap-4">
            <Shelf
              branchId={branchId}
              businessId={businessId}
              inSale={
                new Map(lines.map((line) => [line.item.unitId, line.count]))
              }
              onPick={add}
            />
            {/* On a phone the basket is under the shelf: this says it is filling. */}
            {lines.length > 0 ? (
              <a
                href="#sale"
                className="sticky bottom-3 z-10 flex min-h-13 items-center justify-between gap-3 rounded-control bg-primary px-4 font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring @[64rem]/main:hidden"
              >
                <span aria-live="polite">
                  {lines.length} {lines.length === 1 ? "item" : "items"} in the
                  sale
                </span>
                <span className="tabular-nums">
                  {total === null ? "" : Money.format(total)}
                </span>
              </a>
            ) : null}
          </div>
        )}

        <section
          id="sale"
          aria-label="The sale"
          className="panel flex min-w-0 scroll-mt-20 flex-col gap-4 @[64rem]/main:sticky @[64rem]/main:top-21 @[64rem]/main:h-[calc(100dvh-11.5rem)] @[64rem]/main:overflow-y-auto"
        >
          {justAmount ? null : lines.length === 0 ? (
            <p className="type-body py-6 text-center text-muted-foreground @[64rem]/main:my-auto">
              Choose what the customer is buying.
            </p>
          ) : (
            <ol
              aria-label="Items in the sale"
              className="-mx-2 divide-y @[64rem]/main:min-h-0 @[64rem]/main:flex-1 @[64rem]/main:overflow-y-auto"
            >
              {lines.map((line, at) => {
                const priced = quote.data?.lines.find(
                  (one) => one.id === line.id,
                );
                return (
                  <li key={line.id} className="flex items-stretch">
                    <button
                      type="button"
                      aria-label={`Change ${line.item.name}, ${line.count}`}
                      className="grid min-h-12 min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-control px-2 py-2 text-left text-sm transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      onClick={() => {
                        setEditing(line.id);
                      }}
                    >
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">
                        {line.item.name}{" "}
                        <span className="text-muted-foreground tabular-nums">
                          x {line.count || "0"}
                        </span>
                      </span>
                      <span className="font-medium tabular-nums">
                        {priced && !wrong[at] ? money(priced.total) : ""}
                      </span>
                      {wrong[at] ? (
                        <span className="col-span-2 text-xs text-destructive">
                          {wrong[at]}
                        </span>
                      ) : line.discount.trim() ? (
                        <span className="type-help col-span-2">
                          Less{" "}
                          {money(
                            Money.toWire(discountOf(line) ?? Money.of(0n)),
                          )}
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

          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              className="min-w-0 flex-1 justify-start"
              onClick={() => {
                setChoosing(true);
              }}
            >
              <UserRound aria-hidden />
              <span className="min-w-0 truncate">
                {customer?.name ?? "Add the customer (if you want)"}
              </span>
            </Button>
            {customer ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setCustomer(undefined);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>

          {ready ? <ChangeError error={quote.error} /> : null}
          <dl className="grid gap-1 border-t border-dashed border-border-strong pt-3">
            {quote.data && total !== null && quote.data.discount !== "0" ? (
              <div className="type-body flex justify-between gap-4">
                <dt>Discount</dt>
                <dd className="tabular-nums">-{money(quote.data.discount)}</dd>
              </div>
            ) : null}
            {quote.data && total !== null && quote.data.taxAdded !== "0" ? (
              <div className="type-body flex justify-between gap-4">
                <dt>Tax</dt>
                <dd className="tabular-nums">{money(quote.data.taxAdded)}</dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="font-semibold">Total</dt>
              <dd
                className="text-2xl font-semibold tabular-nums"
                aria-live="polite"
              >
                {total === null ? "GHS 0.00" : Money.format(total)}
              </dd>
            </div>
            {paid.map((part) => (
              <div
                key={part.id}
                className="type-body flex items-center justify-between gap-4"
              >
                <dt>{methodWord(part.method)} taken</dt>
                <dd className="flex items-center gap-1 tabular-nums">
                  {money(part.amount)}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Take off the ${methodWord(part.method).toLowerCase()} part`}
                    onClick={() => {
                      setPaid(paid.filter((one) => one !== part));
                    }}
                  >
                    Undo
                  </Button>
                </dd>
              </div>
            ))}
            {paid.length > 0 && due !== null ? (
              <div className="flex justify-between gap-4 font-semibold">
                <dt>Left to pay</dt>
                <dd className="tabular-nums">{Money.format(due)}</dd>
              </div>
            ) : null}
          </dl>

          {paying && total !== null ? (
            <form onSubmit={pay} noValidate className="grid gap-4">
              <button
                type="button"
                className="type-help flex min-h-11 cursor-pointer items-center gap-1.5 justify-self-start underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  setPaying(false);
                }}
              >
                <ArrowLeft aria-hidden className="size-4" />
                Back to the items
              </button>
              <div
                role="radiogroup"
                aria-label="How they pay"
                className="grid grid-cols-2 gap-2"
              >
                {ways.map(({ icon: Icon, label, way: one }) => (
                  <label
                    key={one}
                    className={cn(
                      "flex min-h-12 cursor-pointer items-center gap-2.5 rounded-control border px-3 text-sm font-medium transition-surface has-focus-visible:ring-2 has-focus-visible:ring-ring",
                      way === one
                        ? "border-primary bg-primary-tint"
                        : "hover:border-border-strong",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${id}-way`}
                      className="sr-only"
                      checked={way === one}
                      onChange={() => {
                        setWay(one);
                        setProblem(undefined);
                      }}
                    />
                    <Icon aria-hidden className="size-4.5 flex-none" />
                    {label}
                  </label>
                ))}
              </div>
              <Field {...(problem ? { "data-invalid": true } : {})}>
                <FieldLabel htmlFor={`${id}-given`}>
                  Amount paid (GHS)
                </FieldLabel>
                <Input
                  id={`${id}-given`}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={14}
                  placeholder={
                    due === null
                      ? "0.00"
                      : Money.format(due).replace("GHS ", "")
                  }
                  value={given}
                  aria-invalid={problem ? true : undefined}
                  onChange={(event) => {
                    setGiven(event.target.value);
                    setProblem(undefined);
                  }}
                />
                {problem ? (
                  <FieldError>{problem}</FieldError>
                ) : (
                  <FieldDescription>
                    {way !== "CREDIT" && short > 0n && mayCredit
                      ? `${Money.format(short)} goes on ${customer ? `${customer.name}'s` : "the customer's"} credit.`
                      : "Leave it empty if they pay it all. If they pay less, the rest goes on their credit."}
                  </FieldDescription>
                )}
              </Field>
              {way === "EXTERNAL" ? (
                <Field>
                  <FieldLabel htmlFor={`${id}-reference`}>
                    Where it went (if you want)
                  </FieldLabel>
                  <Input
                    id={`${id}-reference`}
                    placeholder="MoMo 024 123 4567"
                    maxLength={80}
                    autoComplete="off"
                    value={reference}
                    onChange={(event) => {
                      setReference(event.target.value);
                    }}
                  />
                </Field>
              ) : null}
              <ChangeError error={state.error} />
              <Button type="submit" disabled={state.isLoading}>
                {state.isLoading
                  ? "Recording the sale"
                  : due === null
                    ? "Record the sale"
                    : short > 0n && (way === "CREDIT" || !mayCredit)
                      ? `Take ${Money.format(Money.of(due - short))}, then the rest`
                      : way === "QR"
                        ? `Ask for ${Money.format(Money.of(due - short))}`
                        : `Record ${Money.format(due)}`}
              </Button>
              {short > 0n && way !== "CREDIT" && mayCredit ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={state.isLoading}
                  onClick={() => {
                    take(true);
                  }}
                >
                  They pay the rest another way now
                </Button>
              ) : null}
            </form>
          ) : (
            <Button
              className="min-h-14 text-base"
              disabled={total === null}
              onClick={() => {
                setPaying(true);
              }}
            >
              {total === null ? "Charge" : `Charge ${Money.format(total)}`}
            </Button>
          )}
        </section>
      </div>
      {edited ? (
        <EditLine
          line={edited}
          problem={lineProblem(edited)}
          onChange={(with_) => {
            edit(edited.id, with_);
          }}
          onClose={() => {
            setEditing(undefined);
          }}
          onRemove={() => {
            setEditing(undefined);
            setLines((now) => now.filter((one) => one.id !== edited.id));
          }}
        />
      ) : null}
      {choosing ? (
        <PickCustomer
          businessId={businessId}
          mayAdd={can(me, "customer.create")}
          onClose={() => {
            setChoosing(false);
          }}
          onPick={(one) => {
            setCustomer(one);
            setChoosing(false);
          }}
        />
      ) : null}
    </div>
  );
}
