import { z } from "zod";

import { Money } from "./amounts";
import type { ErrorCode } from "./errors";
import { zId, zMoney, zQuantity } from "./schemas";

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

export const SYNC_OP_TYPES = ["sale.record"] as const;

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
  opId: string;
  status: SyncOpStatus;
}
