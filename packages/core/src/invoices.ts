import { z } from "zod";

import type { BrandingView } from "./branding";
import type { SaleTaxView } from "./sales-view";
import { zId, zMoney, zQuantity } from "./schemas";

/*
 * Invoices to customers. An invoice asks to be paid and does nothing more:
 * no stock leaves and nobody owes, until it is paid. Then it is a sale, and
 * whatever was not paid is the customer's credit. Quotes are no longer
 * written; the ones there are can still be opened by their links.
 */

export const INVOICE_KINDS = ["INVOICE", "QUOTE"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

/** Where one stands. The last four are worked out from its payments and its day. */
export const INVOICE_STATES = [
  "DRAFT",
  "SENT",
  "ACCEPTED",
  "DECLINED",
  "VOID",
  "PART_PAID",
  "PAID",
  "OVERDUE",
  "LAPSED",
] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];
export const INVOICE_STATE_WORDS: Record<InvoiceState, string> = {
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  DRAFT: "Draft",
  LAPSED: "Out of date",
  OVERDUE: "Past its date",
  PAID: "Paid",
  PART_PAID: "Part paid",
  SENT: "Waiting",
  VOID: "Cancelled",
};

/** Where an invoice or a quote stands on a day. */
export function invoiceState(
  one: {
    dueOn: string;
    kind: InvoiceKind;
    left: bigint;
    status: string;
    total: bigint;
  },
  today: string,
): InvoiceState {
  if (one.status !== "SENT") return one.status as InvoiceState;
  if (one.kind === "QUOTE") return one.dueOn < today ? "LAPSED" : "SENT";
  if (one.left <= 0n) return "PAID";
  if (one.dueOn < today) return "OVERDUE";
  return one.left < one.total ? "PART_PAID" : "SENT";
}

const zText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/[^\S\n]+/g, " ").trim())
    .pipe(z.string().max(max))
    .transform((text) => text || null)
    .nullable();

export const zInvoiceInput = z.strictObject({
  branchId: zId,
  /** Where the customer is, as it should read on the page. */
  customerAddress: zText(300),
  customerId: zId,
  customerTin: zText(20),
  /** The day an invoice is due, or a quote stands until. */
  dueOn: z.iso.date(),
  id: zId,
  kind: z.literal("INVOICE"),
  lines: z
    .array(
      z.strictObject({
        count: zQuantity.refine((n) => n > 0n, "Must be more than nothing"),
        discount: zMoney.refine((n) => n >= 0n, "Cannot be below zero"),
        id: zId,
        name: z.string().trim().min(1).max(250),
        unit: z.string().trim().min(1).max(40),
        /** Null for something not in the catalogue, such as delivery. */
        unitId: zId.nullable(),
        unitPrice: zMoney.refine((n) => n >= 0n, "Cannot be below zero"),
      }),
    )
    .min(1)
    .max(100),
  /** Words to the customer. */
  note: zText(1000),
  /** The customer's own order number. */
  reference: zText(60),
  terms: zText(1000),
});
export type InvoiceInput = z.output<typeof zInvoiceInput>;
export type InvoiceInputWire = z.input<typeof zInvoiceInput>;

export const INVOICE_PAYMENTS = ["CASH", "MOMO", "BANK", "CHEQUE"] as const;
export type InvoicePaymentMethod = (typeof INVOICE_PAYMENTS)[number];
export const INVOICE_PAYMENT_WORDS: Record<InvoicePaymentMethod, string> = {
  BANK: "Bank transfer",
  CASH: "Cash",
  CHEQUE: "Cheque",
  MOMO: "Mobile money",
};
/** A payment the shop took for an invoice, on its own word. */
export const zInvoicePayment = z.strictObject({
  amount: zMoney.refine((n) => n > 0n, "Must be more than nothing"),
  id: zId,
  method: z.enum(INVOICE_PAYMENTS),
  reference: zText(80),
});
export const zInvoiceVoid = z.strictObject({
  reason: z.string().trim().min(3).max(300),
  returnId: zId,
});

export interface InvoiceLineView {
  count: string;
  discount: string;
  id: string;
  lineTotal: string;
  name: string;
  unit: string;
  unitId: null | string;
  unitPrice: string;
}

/** What both the shop and the customer see. */
export interface InvoiceDocument {
  customer: { address: null | string; name: string; tin: null | string };
  discount: string;
  dueOn: string;
  issuedOn: null | string;
  kind: InvoiceKind;
  left: string;
  lines: InvoiceLineView[];
  note: null | string;
  /** Null until it is issued. */
  number: null | string;
  paid: string;
  reference: null | string;
  state: InvoiceState;
  tax: null | SaleTaxView;
  terms: null | string;
  total: string;
}

export interface CustomerInvoiceView extends InvoiceDocument {
  branchId: string;
  createdAt: string;
  customerId: string;
  customerPhone: string;
  id: string;
  /** The invoice a quote became, or the quote an invoice came from. */
  linked: null | { id: string; number: null | string };
  payments: {
    amount: string;
    at: string;
    id: string;
    note: null | string;
    verified: boolean;
  }[];
  /** The page the customer opens. */
  path: string;
  saleId: null | string;
  voidReason: null | string;
}

export interface InvoiceRow {
  customer: string;
  dueOn: string;
  id: string;
  issuedOn: null | string;
  kind: InvoiceKind;
  left: string;
  number: null | string;
  state: InvoiceState;
  total: string;
}

export interface InvoicePage {
  invoices: InvoiceRow[];
  next: null | string;
  /** All that is waiting to be paid, and how much of it is late. */
  owed: { count: number; late: string; lateCount: number; total: string };
}

/** An invoice as the customer opens it, with who sent it. */
export interface PublicInvoice extends InvoiceDocument {
  brand: BrandingView;
  business: string;
  branch: string;
  /** Whether it can be paid here by mobile money. */
  payable: boolean;
  tin: null | string;
}
