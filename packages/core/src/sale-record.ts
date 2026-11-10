import { z } from "zod";

import { Money, Quantity } from "./amounts";
import type { ErrorCode } from "./errors";
import {
  checkTenders,
  isDigital,
  lineAmounts,
  TENDER_METHODS,
  type TenderMethod,
} from "./sale-rules";
import { zId, zMoney, zQuantity } from "./schemas";
import type { DigitalSale, SaleRecord } from "./sync";

/*
 * A sale as the phone records it and the server keeps it, version 2
 * (design 7.9, 7.10): lines sold by selling unit with their discounts, any
 * mix of cash, credit and outside transfer, the customer when there is
 * one, and a sale that is only an amount. Both ends parse with these
 * schemas and run the same check, so the sale the cashier saw is the sale
 * the server records.
 */

/** What a sale recorded at the counter can be paid with. Digital tenders are created online (build plan 4.2). */
export const COUNTER_TENDERS = ["CASH", "CREDIT", "EXTERNAL"] as const;
export type CounterTender = (typeof COUNTER_TENDERS)[number];

const zText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));

export const zSaleLine2 = z.strictObject({
  /** How many of the selling unit, in thousandths. */
  count: zQuantity,
  /** Pesewas off the line. */
  discount: zMoney,
  /** Thousandths of the base unit the selling unit held when it was sold. */
  factor: zQuantity,
  id: zId,
  /** What the customer pays for the line: price times count, less the discount. */
  lineTotal: zMoney,
  /** The name as the cashier saw it, with its unit. */
  name: z.string().min(1).max(250),
  /** Null for a line recorded before sales named units. */
  unitId: zId.nullable(),
  unitPrice: zMoney,
  variantId: zId,
});

export const zSaleRecord2 = z.strictObject({
  /** Required when any tender is credit. */
  customerId: zId.nullable(),
  /** BASKET has lines. AMOUNT_ONLY is a total with no lines, and moves no stock. */
  kind: z.enum(["BASKET", "AMOUNT_ONLY"]),
  lines: z.array(zSaleLine2).max(200),
  /** What an amount-only sale was for, in the cashier's words. */
  note: zText(200).nullable(),
  /** <device code>-<counter>, issued offline by the device (design 4.7). */
  number: z.string().regex(/^[A-Z0-9]{1,4}-\d{6}$/),
  /**
   * A manager's approval of a discount over the seller's limit, given by
   * PIN while online (design 6.4). Null when none was needed, or when the
   * phone was offline: the sale is then flagged for the manager to see.
   */
  overrideId: zId.nullable(),
  /**
   * The token of the sale's receipt page, made by the phone so the link
   * can be shared with no network. Left out, the server makes one.
   */
  receiptToken: z
    .string()
    .regex(/^[0-9A-Za-z]{22}$/)
    .optional(),
  saleId: zId,
  /** The membership of whoever was active on the phone (design 6.2). */
  staffId: zId.optional(),
  tenders: z
    .array(
      z.strictObject({
        amount: zMoney,
        id: zId,
        method: z.enum(COUNTER_TENDERS),
        /** For an outside transfer: where the money went, such as "MoMo 024 123 4567". */
        reference: zText(80).nullable(),
      }),
    )
    .max(5),
  total: zMoney,
});
export type SaleRecord2 = z.output<typeof zSaleRecord2>;
/** The same sale as it travels: money and quantities as strings of digits. */
export type SaleRecord2Wire = z.input<typeof zSaleRecord2>;

/**
 * Whether a sale's own numbers and parts agree. The server never repairs
 * them (INV-12): a sale that does not add up is refused whole.
 */
export function checkSaleRecord2(
  sale: Omit<SaleRecord2, "tenders"> & {
    tenders: readonly { amount: Money; id: string; method: TenderMethod }[];
  },
): ErrorCode | null {
  if (sale.kind === "AMOUNT_ONLY") {
    if (sale.lines.length > 0 || sale.total <= 0n) return "AMOUNT_MISMATCH";
  } else {
    if (sale.lines.length === 0) return "AMOUNT_MISMATCH";
    for (const line of sale.lines) {
      try {
        if (lineAmounts(line).total !== line.lineTotal)
          return "AMOUNT_MISMATCH";
      } catch {
        return "AMOUNT_MISMATCH";
      }
    }
    if (Money.sum(sale.lines.map((line) => line.lineTotal)) !== sale.total)
      return "AMOUNT_MISMATCH";
  }
  const ids = [
    ...sale.lines.map((line) => line.id),
    ...sale.tenders.map((tender) => tender.id),
  ];
  if (new Set(ids).size !== ids.length) return "VALIDATION_FAILED";
  return checkTenders(sale.total, sale.tenders, sale.customerId !== null);
}

/**
 * The products of a sale that was recorded as an amount alone, attached
 * afterwards (design 7.9): the only thing ever added to a completed sale.
 * The lines must come to the sale's total exactly; its money is untouched.
 */
export const zAttachInput = z.strictObject({
  /** Made by whoever attaches, so sending it twice attaches once. */
  id: zId,
  lines: z.array(zSaleLine2).min(1).max(200),
});
export type AttachInput = z.output<typeof zAttachInput>;
export type AttachInputWire = z.input<typeof zAttachInput>;

/** Whether lines being attached agree with themselves and come to the sale's total. */
export function checkAttachment(
  total: Money,
  lines: AttachInput["lines"],
): ErrorCode | null {
  for (const line of lines) {
    try {
      if (lineAmounts(line).total !== line.lineTotal) return "AMOUNT_MISMATCH";
    } catch {
      return "AMOUNT_MISMATCH";
    }
  }
  if (new Set(lines.map((line) => line.id)).size !== lines.length)
    return "VALIDATION_FAILED";
  return Money.sum(lines.map((line) => line.lineTotal)) === total
    ? null
    : "AMOUNT_MISMATCH";
}

/**
 * A version 1 sale, read as version 2 (design 7.10): a phone that has not
 * updated still gets its sales in. Version 1 sold by the base unit, for
 * cash, with no discount and no customer.
 */
export function upgradeSaleRecord(old: SaleRecord): SaleRecord2 {
  return {
    customerId: null,
    kind: "BASKET",
    lines: old.lines.map((line) => ({
      count: line.quantity,
      discount: Money.of(0n),
      factor: Quantity.fromWire("1000"),
      id: line.id,
      lineTotal: line.lineTotal,
      name: line.name,
      unitId: null,
      unitPrice: line.unitPrice,
      variantId: line.variantId,
    })),
    note: null,
    number: old.number,
    overrideId: null,
    saleId: old.saleId,
    ...(old.staffId ? { staffId: old.staffId } : {}),
    tenders: old.tenders.map((tender) => ({ ...tender, reference: null })),
    total: old.total,
  };
}

/**
 * A sale the customer pays by mobile money (design 7.9): the same record
 * as any sale, with exactly one digital tender among its tenders. It is
 * made online, never queued: creating it holds its stock and issues what
 * the customer pays with. Any other tender on it (cash in hand, credit) is
 * recorded with it and stands only once the payment is confirmed.
 */
export const zDigitalSaleRecord = zSaleRecord2
  .omit({ receiptToken: true, tenders: true })
  .extend({
    /**
     * Sell although the book says there is not enough free stock (S15).
     * Honoured only where the business allows it.
     */
    sellAnyway: z.boolean(),
    tenders: z
      .array(
        z.strictObject({
          amount: zMoney,
          id: zId,
          method: z.enum(TENDER_METHODS),
          reference: zText(80).nullable(),
        }),
      )
      .min(1)
      .max(5),
  });
export type DigitalSaleRecord = z.output<typeof zDigitalSaleRecord>;
export type DigitalSaleRecordWire = z.input<typeof zDigitalSaleRecord>;

/** Whether a digital sale agrees with itself, and has its one digital tender. */
export function checkDigitalSale(sale: DigitalSaleRecord): ErrorCode | null {
  if (sale.tenders.filter((tender) => isDigital(tender.method)).length !== 1)
    return "VALIDATION_FAILED";
  return checkSaleRecord2(sale);
}

/**
 * A digital sale as the first release of the app sent it, read as the
 * record of today: sold by the base unit, paid whole by QR, nobody named.
 */
export function upgradeDigitalSale(old: DigitalSale): DigitalSaleRecord {
  return {
    ...upgradeSaleRecord({ ...old, tenders: [] }),
    sellAnyway: false,
    tenders: old.tenders.map((tender) => ({ ...tender, reference: null })),
  };
}

/** The newest version of a `sale.record` operation's payload. */
export const SALE_RECORD_VERSION = 2;
