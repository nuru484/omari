"use client";

import {
  type CustomerInvoiceView,
  type InvoiceKind,
  type InvoiceInputWire,
  type MembershipView,
  lineAmounts,
  Money,
  newId,
  Quantity,
} from "@omari/core";
import { Plus, Trash2, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState } from "react";

import { BackTo } from "@/components/business/detail";
import { ChangeError, ListState } from "@/components/business/shared";
import { money, Thumb } from "@/components/catalogue/shared";
import { saved } from "@/components/edit-part";
import { PageBody } from "@/components/page-skeletons";
import { PickCustomer } from "@/components/sales/sell";
import { ListSkeleton } from "@/components/skeletons";
import {
  BranchSelect,
  todayInGhana,
  useBranch,
} from "@/components/stock/shared";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Textarea } from "@/components/ui/textarea";
import { useDebounced } from "@/hooks/use-debounced";
import { useInvoiceQuery, useSaveInvoiceMutation } from "@/redux/invoices-api";
import { useSellableQuery } from "@/redux/sales-api";

import { kindWord } from "./shared";

interface Line {
  count: string;
  discount: string;
  id: string;
  name: string;
  price: string;
  unit: string;
  unitId: null | string;
}

const parsed = <T extends bigint>(parse: (text: string) => T, text: string) => {
  try {
    const value = parse(text.trim().replaceAll(",", ""));
    return value < 0n ? null : value;
  } catch {
    return null;
  }
};
const plain = (wire: string) =>
  Money.format(Money.fromWire(wire)).replace("GHS ", "").replaceAll(",", "");
const amounts = (line: Line) => {
  const count = parsed(Quantity.parse, line.count);
  const unitPrice = parsed(Money.parse, line.price);
  const discount = line.discount.trim()
    ? parsed(Money.parse, line.discount)
    : Money.of(0n);
  if (!count || unitPrice === null || discount === null) return null;
  try {
    return lineAmounts({
      count,
      discount,
      factor: Quantity.of(1000n),
      unitPrice,
    });
  } catch {
    return null;
  }
};
const problemOf = (line: Line) =>
  line.name.trim() === ""
    ? "Say what this is."
    : amounts(line) === null
      ? "Check the quantity, the price and the discount."
      : undefined;

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** Finds something in the catalogue to put on the page. */
function PickItem({
  branchId,
  businessId,
  onClose,
  onPick,
}: {
  branchId: string;
  businessId: string;
  onClose: () => void;
  onPick: (line: Line) => void;
}) {
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim(), 250);
  const found = useSellableQuery({
    branchId,
    businessId,
    ...(search ? { search } : {}),
  });
  const items = found.data?.items ?? [];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add from your products</DialogTitle>
          <DialogDescription>
            Press each one the customer is buying, then close this.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          aria-label="Find an item"
          placeholder="Milo 400g"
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
            found.data && items.length === 0
              ? "Nothing on sale matches."
              : undefined
          }
          skeleton={<ListSkeleton bare rows={5} thumb="square" end="money" />}
        />
        <ul className="max-h-[50dvh] divide-y overflow-y-auto">
          {items.map((item) => (
            <li key={item.unitId}>
              <button
                type="button"
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-control py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => {
                  onPick({
                    count: "1",
                    discount: "",
                    id: newId(),
                    name: item.name,
                    price: plain(item.price),
                    unit: item.unit,
                    unitId: item.unitId,
                  });
                }}
              >
                <Thumb imageUrl={item.imageUrl} name={item.name} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">
                    {item.name}
                  </span>
                  <span className="type-help">
                    {money(item.price)} a {item.unit}
                  </span>
                </span>
                <Plus aria-hidden className="mr-2 size-4.5 flex-none" />
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Writing a quote or an invoice, or changing one not sent yet. */
export function EditInvoice({ id, me }: { id?: string; me: MembershipView }) {
  const { businessId } = me;
  const asked = useSearchParams().get("kind") === "quote" ? "QUOTE" : "INVOICE";
  const found = useInvoiceQuery({ businessId, id: id ?? "" }, { skip: !id });
  if (!id) return <Editor me={me} kind={asked} />;
  return found.data ? (
    <Editor me={me} kind={found.data.kind} before={found.data} />
  ) : (
    <ListState
      error={found.error}
      loading={found.isLoading}
      onRetry={() => void found.refetch()}
      skeleton={<PageBody of="invoices/new" />}
    />
  );
}

function Editor({
  before,
  kind,
  me,
}: {
  before?: CustomerInvoiceView;
  kind: InvoiceKind;
  me: MembershipView;
}) {
  const fieldId = useId();
  const router = useRouter();
  const { businessId } = me;
  const base = `/app/b/${businessId}/invoices`;
  const [invoiceId] = useState(() => before?.id ?? newId());
  const [picked, setPicked] = useState(before?.branchId ?? "");
  const { branchId, open } = useBranch(me, picked);
  const [customer, setCustomer] = useState(
    before ? { id: before.customerId, name: before.customer.name } : undefined,
  );
  const [details, setDetails] = useState({
    address: before?.customer.address ?? "",
    note: before?.note ?? "",
    reference: before?.reference ?? "",
    terms: before?.terms ?? "",
    tin: before?.customer.tin ?? "",
  });
  const [dueOn, setDueOn] = useState(before?.dueOn ?? inDays(14));
  const [lines, setLines] = useState<Line[]>(
    () =>
      before?.lines.map((line) => ({
        count: Quantity.format(Quantity.fromWire(line.count)).replaceAll(
          ",",
          "",
        ),
        discount: line.discount === "0" ? "" : plain(line.discount),
        id: line.id,
        name: line.name,
        price: plain(line.unitPrice),
        unit: line.unit,
        unitId: line.unitId,
      })) ?? [],
  );
  const [open_, setOpen] = useState<"customer" | "item">();
  const [checked, setChecked] = useState(false);
  const [save, state] = useSaveInvoiceMutation();
  const word = kindWord(kind).toLowerCase();
  const subtotal = Money.sum(
    lines.map((line) => amounts(line)?.net ?? Money.of(0n)),
  );
  const change = (lineId: string, with_: Partial<Line>) => {
    setLines((now) =>
      now.map((line) => (line.id === lineId ? { ...line, ...with_ } : line)),
    );
  };
  const typed = (key: keyof typeof details) => ({
    id: `${fieldId}-${key}`,
    onChange: (event: { target: { value: string } }) => {
      setDetails({ ...details, [key]: event.target.value });
    },
    value: details[key],
  });
  const send = () => {
    setChecked(true);
    if (
      !customer ||
      !branchId ||
      lines.length === 0 ||
      lines.some((line) => problemOf(line))
    )
      return;
    const invoice: InvoiceInputWire = {
      branchId,
      customerAddress: details.address,
      customerId: customer.id,
      customerTin: details.tin,
      dueOn,
      id: invoiceId,
      kind,
      lines: lines.map((line) => ({
        count: Quantity.toWire(Quantity.parse(line.count.replaceAll(",", ""))),
        discount: line.discount.trim()
          ? Money.toWire(Money.parse(line.discount.replaceAll(",", "")))
          : "0",
        // A line saved again is written afresh, and its id with it.
        id: newId(),
        name: line.name.trim(),
        unit: line.unit.trim() || "item",
        unitId: line.unitId,
        unitPrice: Money.toWire(Money.parse(line.price.replaceAll(",", ""))),
      })),
      note: details.note,
      reference: details.reference,
      terms: details.terms,
    };
    void save({ businessId, invoice }).then((result) => {
      if (!result.data) return;
      saved("Draft saved");
      router.push(`${base}/${invoiceId}`);
    });
  };
  return (
    <div className="grid min-w-0 gap-4">
      <BackTo href={before ? `${base}/${before.id}` : base} />
      <h1 className="type-page-title">
        {before ? `Edit the draft ${word}` : `New ${word}`}
      </h1>
      <section className="panel grid gap-4 @[40rem]/main:grid-cols-2">
        <Field
          className="min-w-0"
          {...(checked && !customer ? { "data-invalid": true } : {})}
        >
          <FieldLabel htmlFor={`${fieldId}-customer`}>Customer</FieldLabel>
          <Button
            id={`${fieldId}-customer`}
            aria-label={`Customer: ${customer?.name ?? "not chosen"}`}
            variant="outline"
            className="w-full min-w-0 justify-start"
            onClick={() => {
              setOpen("customer");
            }}
          >
            <UserRound aria-hidden />
            <span className="min-w-0 truncate">
              {customer?.name ?? "Choose the customer"}
            </span>
          </Button>
          {checked && !customer ? (
            <FieldError>Choose who this is for.</FieldError>
          ) : null}
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${fieldId}-due`}>
            {kind === "QUOTE" ? "Good until" : "Due on"}
          </FieldLabel>
          <DateField
            id={`${fieldId}-due`}
            min={todayInGhana()}
            value={dueOn}
            onChange={setDueOn}
          />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${fieldId}-address`}>
            Their address (if you want)
          </FieldLabel>
          <Input
            placeholder="12 Oxford Street, Osu, Accra"
            maxLength={300}
            {...typed("address")}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${fieldId}-tin`}>Their TIN</FieldLabel>
            <Input placeholder="C0012345678" maxLength={20} {...typed("tin")} />
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${fieldId}-reference`}>
              Their order number
            </FieldLabel>
            <Input
              placeholder="PO-118"
              maxLength={60}
              {...typed("reference")}
            />
          </Field>
        </div>
        {open.length > 1 ? (
          <BranchSelect open={open} value={branchId} onChange={setPicked} />
        ) : null}
      </section>

      <section className="panel grid gap-4">
        <h2 className="type-section-title">What it is for</h2>
        {lines.length === 0 ? (
          <p
            className={checked ? "type-body text-destructive" : "type-help"}
            role={checked ? "alert" : undefined}
          >
            {checked ? "Add at least one item." : "Nothing added yet."}
          </p>
        ) : (
          <ul className="grid divide-y">
            {lines.map((line) => {
              const worth = amounts(line);
              const problem = checked ? problemOf(line) : undefined;
              return (
                <li
                  key={line.id}
                  className="grid grid-cols-2 items-end gap-3 py-4 first:pt-0 @[52rem]/main:grid-cols-[minmax(0,1fr)_6rem_7rem_7rem_8rem_2.75rem]"
                >
                  <Field className="col-span-2 min-w-0 @[52rem]/main:col-span-1">
                    <FieldLabel htmlFor={`${line.id}-name`}>
                      {line.unitId ? `Item, by the ${line.unit}` : "What it is"}
                    </FieldLabel>
                    <Input
                      id={`${line.id}-name`}
                      placeholder="Delivery to Makola"
                      maxLength={200}
                      value={line.name}
                      onChange={(event) => {
                        change(line.id, { name: event.target.value });
                      }}
                    />
                  </Field>
                  {(
                    [
                      ["count", "Quantity", "1"],
                      ["price", "Price (GHS)", "0.00"],
                      ["discount", "Discount", "0.00"],
                    ] as const
                  ).map(([key, label, placeholder]) => (
                    <Field key={key} className="min-w-0">
                      <FieldLabel htmlFor={`${line.id}-${key}`}>
                        {label}
                      </FieldLabel>
                      <Input
                        id={`${line.id}-${key}`}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder={placeholder}
                        maxLength={14}
                        value={line[key]}
                        onChange={(event) => {
                          change(line.id, { [key]: event.target.value });
                        }}
                      />
                    </Field>
                  ))}
                  <p className="flex min-h-11 items-center justify-end font-medium tabular-nums">
                    {worth ? Money.format(worth.net) : ""}
                  </p>
                  <Button
                    variant="ghost"
                    className="size-11 justify-self-end p-0 text-destructive max-[52rem]:col-start-2"
                    aria-label={`Remove ${line.name || "this line"}`}
                    onClick={() => {
                      setLines((now) => now.filter((one) => one !== line));
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                  {problem ? (
                    <FieldError className="col-span-full">{problem}</FieldError>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!branchId || lines.length >= 100}
              onClick={() => {
                setOpen("item");
              }}
            >
              <Plus aria-hidden />
              From your products
            </Button>
            <Button
              variant="outline"
              disabled={lines.length >= 100}
              onClick={() => {
                setLines((now) => [
                  ...now,
                  {
                    count: "1",
                    discount: "",
                    id: newId(),
                    name: "",
                    price: "",
                    unit: "item",
                    unitId: null,
                  },
                ]);
              }}
            >
              <Plus aria-hidden />
              Something else
            </Button>
          </div>
          <p className="flex items-baseline gap-3">
            <span className="type-help">Before any tax</span>
            <span className="text-2xl font-semibold tabular-nums">
              {Money.format(subtotal)}
            </span>
          </p>
        </div>
      </section>

      <section className="panel grid gap-4 @[40rem]/main:grid-cols-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${fieldId}-note`}>
            Note to the customer (if you want)
          </FieldLabel>
          <Textarea
            rows={3}
            placeholder="Thank you for your order."
            maxLength={1000}
            {...typed("note")}
          />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${fieldId}-terms`}>
            Terms (if you want)
          </FieldLabel>
          <Textarea
            rows={3}
            placeholder="Pay by mobile money or to GCB 1234567890."
            maxLength={1000}
            {...typed("terms")}
          />
        </Field>
      </section>
      <ChangeError error={state.error} />
      <div className="grid gap-2">
        <Button
          className="sm:justify-self-start"
          disabled={state.isLoading}
          onClick={send}
        >
          {state.isLoading ? "Saving" : "Save the draft"}
        </Button>
        <FieldDescription>
          You see the whole {word} before anything is sent.
        </FieldDescription>
      </div>
      {open_ === "customer" ? (
        <PickCustomer
          businessId={businessId}
          mayAdd
          onClose={() => {
            setOpen(undefined);
          }}
          onPick={(one) => {
            setCustomer(one);
            setOpen(undefined);
          }}
        />
      ) : null}
      {open_ === "item" ? (
        <PickItem
          branchId={branchId}
          businessId={businessId}
          onClose={() => {
            setOpen(undefined);
          }}
          onPick={(line) => {
            setLines((now) => [...now, line]);
            saved(`${line.name} added`);
          }}
        />
      ) : null}
    </div>
  );
}
