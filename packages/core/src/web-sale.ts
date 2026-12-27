import { z } from "zod";

import { TENDER_METHODS } from "./sale-rules";
import { zId, zMoney, zQuantity } from "./schemas";

/*
 * A sale made in a browser. A phone works its prices and tax out alone
 * because it may have no network; a browser always has the server, so it
 * says only what is being sold and the server says what that comes to.
 */

const zText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));

const zWebLine = z.strictObject({
  /** How many of the selling unit, in thousandths. */
  count: zQuantity.refine((n) => n > 0n, "Must be more than nothing"),
  /** Pesewas off the line. */
  discount: zMoney.refine((n) => n >= 0n, "Cannot be below zero"),
  id: zId,
  unitId: zId,
});

/** What is in the basket: goods, or an amount alone with what it was for. */
const basket = {
  /** Pesewas, for a sale that is only an amount. Null for one with lines. */
  amount: zMoney.refine((n) => n > 0n, "Must be more than nothing").nullable(),
  branchId: zId,
  lines: z.array(zWebLine).max(200),
};
const whole = (sale: { amount: bigint | null; lines: readonly unknown[] }) =>
  (sale.amount === null) === sale.lines.length > 0;

/** Asks what a basket comes to, with nothing recorded. */
export const zWebQuote = z
  .strictObject(basket)
  .refine(whole, "Goods, or an amount, and not both");
export type WebQuote = z.output<typeof zWebQuote>;

export const zWebSale = z
  .strictObject({
    ...basket,
    customerId: zId.nullable(),
    /** The sale's own id: sent twice, it is recorded once. */
    id: zId,
    note: zText(200).nullable(),
    tenders: z
      .array(
        z.strictObject({
          amount: zMoney,
          id: zId,
          /** QR is mobile money, which waits for the customer to approve. */
          method: z.enum(TENDER_METHODS).exclude(["USSD"]),
          reference: zText(80).nullable(),
        }),
      )
      .max(5),
    /** What the seller was shown. A price changed since is refused, not charged. */
    total: zMoney,
  })
  .refine(whole, "Goods, or an amount, and not both");
export type WebSale = z.output<typeof zWebSale>;
export type WebSaleWire = z.input<typeof zWebSale>;

export interface WebQuoteView {
  discount: string;
  lines: { id: string; total: string; unitPrice: string }[];
  /** Tax on top of the prices; "0" where prices hold it. */
  taxAdded: string;
  total: string;
}

/** What was recorded, or what the customer now has to pay. */
export interface WebSaleDone {
  id: string;
  number: string;
  /** For mobile money: what the QR carries, and the six digits. */
  pay: null | { code: null | string; token: string };
}

/** One thing that can be sold at a branch, by one of the units it is sold in. */
export interface SellableRow {
  baseUnit: string;
  imageUrl: null | string;
  name: string;
  /** Thousandths of the base unit at the branch; null when it is not counted. */
  onHand: null | string;
  /** The branch's price, in pesewas. */
  price: string;
  unit: string;
  unitId: string;
}
