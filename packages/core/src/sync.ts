import type { ReceiptSmsState } from "./sales-view";
import { z } from "zod";

import { isPermission, usualAccess } from "./access";
import { Money } from "./amounts";
import type { ErrorCode } from "./errors";
import { zId, zMoney, zQuantity } from "./schemas";
import { NO_PHONE_TAX, zPhoneTax } from "./tax";

/*
 * What a phone pushes and the server applies (design 7.10). Both ends parse
 * with these schemas and run the same checks, so the sale the phone showed
 * is the sale the server records.
 */

const zSaleLine = z.strictObject({
  id: zId,
  variantId: zId,
  /** The name as the cashier saw it. */
  name: z.string().min(1).max(250),
  quantity: zQuantity,
  unitPrice: zMoney,
  lineTotal: zMoney,
});

const saleShape = <M extends "CASH" | "QR">(method: M) =>
  z.strictObject({
    saleId: zId,
    /** <device code>-<counter>, issued offline by the device (design 4.7). */
    number: z.string().regex(/^[A-Z0-9]{1,4}-\d{6}$/),
    /**
     * The membership of whoever was active on the phone (design 6.2). Left
     * out, the sale belongs to the person signed in on it.
     */
    staffId: zId.optional(),
    lines: z.array(zSaleLine).min(1).max(200),
    tenders: z
      .array(
        z.strictObject({ id: zId, method: z.literal(method), amount: zMoney }),
      )
      .length(1),
    total: zMoney,
  });

/** A sale recorded on the phone and already complete: version 1 takes cash. */
export const zSaleRecord = saleShape("CASH");
/**
 * A sale that waits for the customer to pay by mobile money. It is created
 * online and never queued (design 7.10): its one tender is the QR.
 */
export const zDigitalSale = saleShape("QR");
export type DigitalSale = z.output<typeof zDigitalSale>;
export type DigitalSaleWire = z.input<typeof zDigitalSale>;
export type SaleRecord = z.output<typeof zSaleRecord>;
/** The same sale as it travels: money and quantities as strings of digits. */
export type SaleRecordWire = z.input<typeof zSaleRecord>;

/** Whether a sale's own numbers agree. The server never repairs them (INV-12). */
export function checkSaleRecord(
  sale: SaleRecord | DigitalSale,
): ErrorCode | null {
  for (const line of sale.lines)
    if (
      line.quantity <= 0n ||
      line.unitPrice < 0n ||
      Money.times(line.unitPrice, line.quantity) !== line.lineTotal
    )
      return "AMOUNT_MISMATCH";
  const lines = Money.sum(sale.lines.map((line) => line.lineTotal));
  const tendered = Money.sum(sale.tenders.map((tender) => tender.amount));
  return lines === sale.total && tendered === sale.total
    ? null
    : "AMOUNT_MISMATCH";
}

export const SYNC_OP_TYPES = [
  "sale.record",
  "customer.upsert",
  "credit.repayment",
] as const;

/** One queued operation. The payload is judged per operation, by its type. */
export const zSyncOp = z.strictObject({
  opId: zId,
  /** The device's own order: the server applies a batch by it. */
  seq: z.number().int().positive(),
  type: z.string().min(1).max(40),
  schemaVersion: z.number().int().positive(),
  occurredAt: z.iso.datetime(),
  payload: z.unknown(),
});
export type SyncOpWire = z.input<typeof zSyncOp>;

export const zSyncPush = z.strictObject({
  ops: z.array(zSyncOp).min(1).max(100),
});

export type SyncOpStatus = "APPLIED" | "DUPLICATE" | "HELD" | "REJECTED";

/** The server's decision on one operation. Every status here is final. */
export interface SyncOpResult {
  code?: ErrorCode;
  /**
   * For a customer the business already had under another id (design 7.10):
   * the id the phone made now stands for this one.
   */
  mergedInto?: string;
  opId: string;
  /** For a sale whose receipt was due by SMS: whether it was texted or skipped for want of credits. */
  receiptSms?: ReceiptSmsState;
  status: SyncOpStatus;
}

/**
 * What a manager decides about an operation the server could not simply
 * apply (design 7.10). A held one is accepted, which applies it as it was
 * sent, or rejected with the reason. A rejected one is dismissed once
 * someone has seen it.
 */
export const zOpReview = z.strictObject({
  action: z.enum(["ACCEPT", "REJECT", "DISMISS"]),
  note: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(300))
    .nullable(),
});

export const zAttentionFilter = z.strictObject({
  after: zId.optional(),
  status: z.enum(["HELD", "REJECTED"]).optional(),
});

/** An operation waiting for a person: held for a decision, or rejected and not yet seen. */
export interface AttentionRow {
  /** Why: the code the phone was told. */
  code: null | string;
  /** The phone it came from, by its code and name. */
  device: string;
  /** Who was signed in on the phone when it was sent. */
  member: null | string;
  /** A sale's number, or a customer's name: what the operation is about. */
  about: null | string;
  /** A sale's total, or what a customer paid back, in pesewas. */
  amount: null | string;
  /** What a sale was of, as the phone sent it. */
  items: { count: null | string; name: string; total: null | string }[];
  /** How a sale was paid. */
  paid: { amount: string; method: string }[];
  occurredAt: null | string;
  opId: string;
  receivedAt: string;
  status: "HELD" | "REJECTED";
  type: string;
}

const zDigits = z.string().regex(/^-?\d+$/);
const zStatus = z.enum(["ACTIVE", "ARCHIVED"]);

const zPulledCategory = z.object({
  /** A tombstone: the phone forgets this category. */
  deleted: z.boolean(),
  id: zId,
  name: z.string(),
  position: z.number().int(),
});
const zPulledProduct = z.object({
  categoryId: zId.nullable(),
  id: zId,
  imageUrl: z.string().nullable(),
  kind: z.enum(["STOCKED", "UNTRACKED", "RECIPE"]),
  name: z.string(),
  status: zStatus,
  /** What it is taxed under; null for the business's default, and from a server that does not send it yet. */
  taxCategoryId: zId.nullable().default(null),
});
const zPulledVariant = z.object({
  baseUnit: z.string(),
  id: zId,
  name: z.string().nullable(),
  productId: zId,
  status: zStatus,
});
const zPulledUnit = z.object({
  barcode: z.string().nullable(),
  factor: zDigits,
  id: zId,
  name: z.string(),
  /** Pesewas at the phone's branch: its own price where it has one. */
  price: zDigits,
  status: zStatus,
  variantId: zId,
});
const zPulledCustomer = z.object({
  /** The customer asked to be forgotten: the phone drops them. */
  deleted: z.boolean().default(false),
  id: zId,
  name: z.string(),
  phone: z.string(),
});
const zPulledStock = z.object({
  /** Only for a member who may see cost; absent for everyone else. */
  averageCost: zDigits.nullable().optional(),
  onHand: zDigits,
  reorderAt: zDigits.nullable(),
  variantId: zId,
});

/**
 * What a phone is sent by `GET /v1/sync/pull` (design 7.10): the rows of
 * its business and branch that changed, a page at a time. The phone passes
 * `cursor` back as it was given; while `more` is true there is another
 * page now. Rows are upserted by id, so a row sent twice does no harm.
 */
export const zPullPage = z.object({
  /** What the signed-in member may see. When it changes, the phone starts over. */
  access: z.object({ costs: z.boolean(), customers: z.boolean() }),
  branch: z.object({ name: z.string() }),
  business: z.object({ name: z.string() }),
  changes: z.object({
    categories: z.array(zPulledCategory),
    /** Only for a member who may see customers; empty for everyone else. */
    customers: z.array(zPulledCustomer),
    products: z.array(zPulledProduct),
    stock: z.array(zPulledStock),
    units: z.array(zPulledUnit),
    variants: z.array(zPulledVariant),
  }),
  cursor: z.string(),
  device: z.object({ code: z.string() }),
  /** The membership of the person signed in on the phone. */
  me: zId,
  more: z.boolean(),
  /** True when this is a fresh start: the phone drops what the last member's role let it hold. */
  reset: z.boolean(),
  /** What the business has set that the counter must know with no network. */
  settings: z.object({
    /** The most a seller may take off a line alone, in hundredths of a percent. */
    discountLimitBp: z.number().int(),
    /** How many days the phone may sell without reaching the server (design 6.2). */
    offlineWindowDays: z.number().int().positive(),
    /**
     * Mobile money is paused across Omari, so the counter says so before a
     * cashier tries it. Absent from a server that does not send it yet.
     */
    providerPaused: z.boolean().default(false),
    /**
     * This business's subscription is suspended for want of paying: mobile
     * money is off for it until it is paid. Absent from a server that does
     * not send it yet.
     */
    subscriptionSuspended: z.boolean().default(false),
    /** The owner shows the finer stock work in the app. Absent from an older server: not shown. */
    stockTools: z.boolean().default(false),
    /** The tax the counter charges with no network. Absent from a server that does not send it yet: none. */
    tax: zPhoneTax.default(NO_PHONE_TAX),
  }),
  staff: z.array(
    z
      .object({
        id: zId,
        name: z.string(),
        /** Absent from an older server; one this app does not know is left out. */
        permissions: z.array(z.string()).optional(),
        pinSalt: z.string(),
        pinVerifier: z.string(),
        role: z.enum(["OWNER", "MANAGER", "CASHIER", "STOCK_KEEPER"]),
      })
      .transform((member) => ({
        ...member,
        permissions:
          member.permissions?.filter(isPermission) ?? usualAccess(member.role),
      })),
  ),
});
export type PullPage = z.infer<typeof zPullPage>;
export type PulledCategory = z.infer<typeof zPulledCategory>;
export type PulledCustomer = z.infer<typeof zPulledCustomer>;
export type PulledProduct = z.infer<typeof zPulledProduct>;
export type PulledVariant = z.infer<typeof zPulledVariant>;
export type PulledUnit = z.infer<typeof zPulledUnit>;
export type PulledStock = z.infer<typeof zPulledStock>;

/** What a phone says of itself at each contact. */
export const zHeartbeat = z.strictObject({
  cursor: z.string().max(400).optional(),
  /** When the oldest operation it still holds happened. */
  oldest: z.iso.datetime().optional(),
  /** Operations it holds that the server does not have. */
  queued: z.coerce.number().int().min(0).max(100_000).optional(),
});
