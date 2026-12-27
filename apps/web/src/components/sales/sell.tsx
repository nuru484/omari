"use client";

import {
  can,
  type CustomerRow,
  type MembershipView,
  methodWord,
  Money,
  newId,
  Quantity,
  type SellableRow,
  type WebSaleDone,
  type WebSaleWire,
  zCustomerEdit,
} from "@omari/core";
import {
  Banknote,
  CircleCheck,
  HandCoins,
  Landmark,
  type LucideIcon,
  Minus,
  Plus,
  QrCode,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  type ReactNode,
  type SubmitEvent,
  useId,
  useRef,
  useState,
} from "react";

import {
  ChangeError,
  ConfirmButton,
  ListState,
} from "@/components/business/shared";
import { money, Thumb } from "@/components/catalogue/shared";
import { CustomerFields, owesWords } from "@/components/customers/customers";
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
import { qrPath } from "@/lib/qr";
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

/** What is on sale at the branch. Typing narrows it; a scanned barcode adds straight away. */
function Shelf({
  branchId,
  businessId,
  onPick,
}: {
  branchId: string;
  businessId: string;
  onPick: (item: SellableRow) => void;
}) {
  const id = useId();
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
    <section className="panel grid content-start gap-4">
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
              setMissing(undefined);
            }}
          />
          {missing ? (
            <FieldError>Nothing on sale matches {missing}.</FieldError>
          ) : null}
        </Field>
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
      <ul
        className={cn(
          "grid gap-2 @[40rem]/main:grid-cols-2 @[64rem]/main:max-h-[62dvh] @[64rem]/main:overflow-y-auto",
          found.isFetching && "opacity-70",
        )}
      >
        {items.map((item) => (
          <li key={item.unitId} className="min-w-0">
            <button
              type="button"
              className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-control border p-2.5 text-left transition-surface outline-none hover:border-border-strong hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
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
                <span className="type-help line-clamp-1 [overflow-wrap:anywhere]">
                  {item.unit}
                  {item.onHand === null
                    ? ""
                    : `, ${stockAmount(item.onHand, item.baseUnit)} left`}
                </span>
              </span>
              <span className="flex-none text-sm font-semibold tabular-nums">
                {money(item.price)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whoever is buying: found by name or number, or added here. */
function PickCustomer({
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
        change={null}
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
  change,
  done,
  onNew,
  total,
}: {
  businessId: string;
  /** Cash to hand back, when there is any. */
  change: Money | null;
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
      {change !== null && change > 0n ? (
        <p className="rounded-control bg-primary-tint px-4 py-3 text-lg font-semibold">
          Give {Money.format(change)} change
        </p>
      ) : null}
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
  const [way, setWay] = useState<Way>("CASH");
  /** What this payment is, as typed; empty is all that is left. */
  const [given, setGiven] = useState("");
  const [reference, setReference] = useState("");
  /** Parts already taken, before the last. */
  const [paid, setPaid] = useState<Tender[]>([]);
  const [problem, setProblem] = useState<string>();
  const [change, setChange] = useState<Money | null>(null);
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
  const step = (line: BasketLine, by: bigint) => {
    const next = (countOf(line) ?? 0n) + by;
    if (next <= 0n) setLines((now) => now.filter((one) => one.id !== line.id));
    else
      edit(line.id, {
        count: Quantity.format(Quantity.of(next)).replaceAll(",", ""),
      });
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
  const pay = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (total === null || due === null) return;
    setProblem(undefined);
    if (total === 0n) {
      send([]);
      return;
    }
    const typed = given.trim() === "" ? due : read(Money.parse, given);
    if (typed === null || typed === 0n) {
      setProblem("Enter an amount in cedis, such as 50 or 49.50.");
      return;
    }
    if (way !== "CASH" && typed > due) {
      setProblem(`Only ${Money.format(due)} is left to pay.`);
      return;
    }
    if (way === "CREDIT" && !customer) {
      setProblem("Choose who is buying: credit is written to their name.");
      return;
    }
    const part = typed < due ? typed : due;
    const tender: Tender = {
      amount: Money.toWire(Money.of(part)),
      id: newId(),
      method: way,
      reference: way === "EXTERNAL" ? reference.trim() || null : null,
    };
    if (part < due) {
      if (paid.length >= 4) {
        setProblem("A sale can be paid in at most five parts.");
        return;
      }
      setPaidFor(asked);
      setPaid([...paid, tender]);
      setGiven("");
      setReference("");
      return;
    }
    setChange(way === "CASH" ? Money.of(typed - due) : null);
    send([...paid, tender]);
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
        change={change}
        done={state.data}
        total={quote.data?.total ?? "0"}
        onNew={onNew}
      />
    );

  const ways = WAYS.filter(
    (one) =>
      (one.way !== "CREDIT" || can(me, "credit.give")) &&
      (one.way !== "QR" ||
        (can(me, "sale.collect_digital") &&
          !paid.some((part) => part.method === "QR"))),
  );
  const typedNow = given.trim() === "" ? null : read(Money.parse, given);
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
            <Shelf branchId={branchId} businessId={businessId} onPick={add} />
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
          className="panel grid min-w-0 scroll-mt-20 content-start gap-4 @[64rem]/main:sticky @[64rem]/main:top-21"
        >
          {justAmount ? null : lines.length === 0 ? (
            <p className="type-body py-6 text-center text-muted-foreground">
              Choose what the customer is buying.
            </p>
          ) : (
            <ul className="grid gap-3 @[64rem]/main:max-h-[36dvh] @[64rem]/main:overflow-y-auto @[64rem]/main:p-0.5">
              {lines.map((line, at) => {
                const priced = quote.data?.lines.find(
                  (one) => one.id === line.id,
                );
                return (
                  <li key={line.id} className="grid gap-2 border-b pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                        {line.item.name}
                        <span className="type-help block">
                          {money(line.item.price)} a {line.item.unit}
                        </span>
                      </p>
                      <span className="flex-none text-sm font-semibold tabular-nums">
                        {priced && !wrong[at] ? money(priced.total) : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        className="size-11 p-0"
                        aria-label={`One less ${line.item.name}`}
                        onClick={() => {
                          step(line, -1000n);
                        }}
                      >
                        <Minus aria-hidden />
                      </Button>
                      <Input
                        aria-label={`How many ${line.item.name}`}
                        className="w-18 text-center"
                        inputMode="decimal"
                        maxLength={12}
                        value={line.count}
                        aria-invalid={wrong[at] ? true : undefined}
                        onChange={(event) => {
                          edit(line.id, { count: event.target.value });
                        }}
                      />
                      <Button
                        variant="outline"
                        className="size-11 p-0"
                        aria-label={`One more ${line.item.name}`}
                        onClick={() => {
                          step(line, 1000n);
                        }}
                      >
                        <Plus aria-hidden />
                      </Button>
                      <Input
                        aria-label={`Discount on ${line.item.name} in cedis`}
                        className="w-16 min-w-0 flex-1"
                        inputMode="decimal"
                        placeholder="Discount"
                        maxLength={12}
                        value={line.discount}
                        onChange={(event) => {
                          edit(line.id, { discount: event.target.value });
                        }}
                      />
                      <Button
                        variant="ghost"
                        className="size-11 p-0 text-destructive"
                        aria-label={`Remove ${line.item.name}`}
                        onClick={() => {
                          setLines((now) =>
                            now.filter((one) => one.id !== line.id),
                          );
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                    {wrong[at] ? (
                      <p role="alert" className="text-sm text-destructive">
                        {wrong[at]}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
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

          <form onSubmit={pay} noValidate className="grid gap-4">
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
                {way === "CASH" ? "Cash given (GHS)" : "Amount (GHS)"}
              </FieldLabel>
              <Input
                id={`${id}-given`}
                inputMode="decimal"
                autoComplete="off"
                maxLength={14}
                placeholder={
                  due === null ? "0.00" : Money.format(due).replace("GHS ", "")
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
                  {due !== null &&
                  typedNow !== null &&
                  typedNow > due &&
                  way === "CASH"
                    ? `Change to give: ${Money.format(Money.of(typedNow - due))}.`
                    : "Leave it empty if they pay it all. Less than that, and you choose how the rest is paid."}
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
            <Button type="submit" disabled={total === null || state.isLoading}>
              {state.isLoading
                ? "Recording the sale"
                : total === null || due === null
                  ? "Record the sale"
                  : typedNow !== null && typedNow > 0n && typedNow < due
                    ? `Take ${Money.format(Money.of(typedNow))}, then the rest`
                    : way === "QR"
                      ? `Ask for ${Money.format(due)}`
                      : `Record ${Money.format(due)}`}
            </Button>
          </form>
        </section>
      </div>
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
