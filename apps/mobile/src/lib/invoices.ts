import {
  type CustomerInvoiceView,
  type InvoiceInputWire,
  type InvoiceKind,
  type InvoicePage,
  type InvoicePaymentMethod,
  lineAmounts,
  Money,
  newId,
  Quantity,
  type SellableRow,
} from "@omari/core";

import type { Session } from "./session";
import { plainCount, plainMoney } from "./stock";

/** A line of a quote or an invoice as it is typed. */
export interface InvoiceLineDraft {
  count: string;
  discount: string;
  id: string;
  name: string;
  price: string;
  unit: string;
  /** Null for something that is not a product, such as delivery. */
  unitId: null | string;
}

export interface InvoiceDraft {
  address: string;
  customer: null | { id: string; name: string };
  /** Typed as YYYY-MM-DD. */
  dueOn: string;
  id: string;
  kind: InvoiceKind;
  lines: InvoiceLineDraft[];
  note: string;
}

const typed = <T extends bigint>(
  parse: (text: string) => T,
  text: string,
): null | T => {
  try {
    const value = parse(text.trim());
    return value < 0n ? null : value;
  } catch {
    return null;
  }
};

/** What a line comes to before any tax; null while it does not read. */
export function lineNet(line: InvoiceLineDraft): Money | null {
  const count = typed(Quantity.parse, line.count);
  const unitPrice = typed(Money.parse, line.price);
  const discount = line.discount.trim()
    ? typed(Money.parse, line.discount)
    : Money.of(0n);
  if (!count || unitPrice === null || discount === null) return null;
  try {
    return lineAmounts({
      count,
      discount,
      factor: Quantity.of(1000n),
      unitPrice,
    }).net;
  } catch {
    return null;
  }
}

export const lineProblem = (line: InvoiceLineDraft): string | undefined =>
  line.name.trim() === ""
    ? "Say what this is."
    : lineNet(line) === null
      ? "Check how many, the price and the discount."
      : undefined;

/** The first thing to put right before a draft can be saved; none when it can. */
export function draftProblem(
  draft: InvoiceDraft,
  today: string,
): string | undefined {
  if (!draft.customer) return "Choose the customer.";
  if (draft.lines.length === 0) return "Add at least one item.";
  if (draft.lines.some(lineProblem)) return "Check the items marked in red.";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.dueOn) ||
    Number.isNaN(Date.parse(draft.dueOn))
  )
    return "Enter the date as year-month-day, such as 2027-01-31.";
  return draft.dueOn < today ? "That day has already passed." : undefined;
}

/** A day so many days from now, as YYYY-MM-DD in Ghana's time. */
export const dayFrom = (now: Date, days: number): string =>
  new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

export const emptyInvoice = (kind: InvoiceKind, now: Date): InvoiceDraft => ({
  address: "",
  customer: null,
  dueOn: dayFrom(now, 14),
  id: newId(),
  kind,
  lines: [],
  note: "",
});

/** One not sent yet, opened to be changed. */
export const draftOfInvoice = (invoice: CustomerInvoiceView): InvoiceDraft => ({
  address: invoice.customer.address ?? "",
  customer: { id: invoice.customerId, name: invoice.customer.name },
  dueOn: invoice.dueOn,
  id: invoice.id,
  kind: invoice.kind,
  lines: invoice.lines.map((line) => ({
    count: plainCount(Quantity.fromWire(line.count)),
    discount: line.discount === "0" ? "" : plainMoney(line.discount),
    id: line.id,
    name: line.name,
    price: plainMoney(line.unitPrice),
    unit: line.unit,
    unitId: line.unitId,
  })),
  note: invoice.note ?? "",
});

/** Puts a product on the page: one more of it, or a line of its own. */
export function addItem(
  lines: readonly InvoiceLineDraft[],
  item: SellableRow,
): InvoiceLineDraft[] {
  const held = lines.find((line) => line.unitId === item.unitId);
  const count = held ? typed(Quantity.parse, held.count) : null;
  return held && count !== null
    ? lines.map((line) =>
        line === held
          ? { ...line, count: plainCount(Quantity.of(count + 1000n)) }
          : line,
      )
    : [
        ...lines,
        {
          count: "1",
          discount: "",
          id: newId(),
          name: item.name,
          price: plainMoney(item.price),
          unit: item.unit,
          unitId: item.unitId,
        },
      ];
}

/**
 * The draft as it is sent. What the phone does not show, such as the terms
 * written on the web, goes back as it came.
 */
export const invoiceBody = (
  draft: InvoiceDraft,
  branchId: string,
  before?: CustomerInvoiceView,
): InvoiceInputWire => ({
  branchId: before?.branchId ?? branchId,
  customerAddress: draft.address,
  customerId: draft.customer?.id ?? "",
  customerTin: before?.customer.tin ?? null,
  dueOn: draft.dueOn,
  id: draft.id,
  kind: draft.kind,
  lines: draft.lines.map((line) => ({
    count: Quantity.toWire(Quantity.parse(line.count)),
    discount: line.discount.trim()
      ? Money.toWire(Money.parse(line.discount))
      : "0",
    // A line saved again is written afresh, and its id with it.
    id: newId(),
    name: line.name.trim(),
    unit: line.unit,
    unitId: line.unitId,
    unitPrice: Money.toWire(Money.parse(line.price)),
  })),
  note: draft.note,
  reference: before?.reference ?? null,
  terms: before?.terms ?? null,
});

const query = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");

/** The server's side of quotes and invoices. All of it needs the network. */
export function createInvoices(session: Pick<Session, "request">) {
  const at = (businessId: string, rest = "") =>
    `/businesses/${businessId}/invoices${rest}`;
  const one = async (
    method: Parameters<Session["request"]>[0],
    path: string,
    body?: unknown,
  ) => (await session.request(method, path, body)) as CustomerInvoiceView;
  return {
    list: async (
      businessId: string,
      filter: { after?: string; kind: InvoiceKind; show?: "OPEN" | "OVERDUE" },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `?${query(filter)}`),
      )) as InvoicePage,
    move: (
      businessId: string,
      id: string,
      to: "decline" | "invoice" | "issue",
    ) => one("POST", at(businessId, `/${id}/${to}`)),
    pay: (
      businessId: string,
      id: string,
      payment: { amount: string; id: string; method: InvoicePaymentMethod },
    ) =>
      one("POST", at(businessId, `/${id}/payments`), {
        ...payment,
        reference: null,
      }),
    read: (businessId: string, id: string) =>
      one("GET", at(businessId, `/${id}`)),
    remove: async (businessId: string, id: string): Promise<void> => {
      await session.request("POST", at(businessId, `/${id}/remove`));
    },
    save: (businessId: string, body: InvoiceInputWire) =>
      one("PUT", at(businessId), body),
    /** What can be put on one from the shop's products. */
    items: async (businessId: string, branchId: string, search: string) =>
      (await session.request(
        "GET",
        `/businesses/${businessId}/sales/sellable?${query({
          branchId,
          ...(search.trim() ? { search: search.trim() } : {}),
        })}`,
      )) as { exact: boolean; items: SellableRow[] },
  };
}
