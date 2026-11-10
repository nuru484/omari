import { z } from "zod";

import { Cost, Money, Quantity } from "./amounts";
import { zId, zMoney, zQuantity } from "./schemas";

/** Why stock was changed by hand (design 7.5). OTHER needs a note saying why. */
export const ADJUSTMENT_REASONS = [
  "DAMAGE",
  "THEFT",
  "CORRECTION",
  "EXPIRED",
  "OTHER",
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/** Every way stock moves. Only some are built yet; the ledger names them all. */
export const MOVEMENT_TYPES = [
  "OPENING",
  "RECEIPT",
  "SALE",
  "RECIPE_CONSUMPTION",
  "RETURN",
  "ADJUSTMENT",
  "STOCKTAKE",
  "TRANSFER_OUT",
  "TRANSFER_IN",
  "EXPIRY_WRITE_OFF",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Rounds half away from zero, as every amount in the ledger does. */
function divideRounded(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  const twice = (r < 0n ? -r : r) * 2n;
  if (twice < d) return q;
  return n < 0n ? q - 1n : q + 1n;
}

/** How many base units a count of a selling unit is: 3 cartons of 24 is 72. */
export const toBaseQuantity = (count: Quantity, factor: Quantity): Quantity =>
  Quantity.of(divideRounded(count * factor, 1000n));

/** What one base unit cost, from what one selling unit cost: a carton of 24 at GHS 100.00 is 4.16667 a piece. */
export const costPerBaseUnit = (each: Money, factor: Quantity): Cost =>
  Cost.of(divideRounded(each * 1_000_000n, factor));

/**
 * The average cost of a position after stock comes in (design 7.5): the
 * weighted average of what was there and what arrived. With nothing in
 * stock, or less than nothing, or no average yet, it is the cost of what
 * arrived. Stock that arrives with no known cost leaves the average alone.
 */
export function averageAfterReceipt(
  position: { averageCost: Cost | null; onHand: Quantity },
  received: { cost: Cost | null; quantity: Quantity },
): Cost | null {
  if (received.cost === null) return position.averageCost;
  if (position.averageCost === null || position.onHand <= 0n)
    return received.cost;
  return Cost.of(
    divideRounded(
      position.onHand * position.averageCost +
        received.quantity * received.cost,
      position.onHand + received.quantity,
    ),
  );
}

/** Whether a position is at or under the level its branch reorders at. */
export const isLow = (onHand: bigint, reorderAt: bigint | null): boolean =>
  reorderAt !== null && onHand <= reorderAt;

const positive = zQuantity.refine((n) => n > 0n, "Must be more than nothing");
const zNote = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(300));

/** A batch as it is written on the goods: a number, and a last day if they expire. */
export const zBatchInput = z.strictObject({
  /** The last day it may be sold, as YYYY-MM-DD. Null for goods that do not expire. */
  expiresOn: z.iso.date().nullable(),
  number: z.string().trim().min(1).max(60),
});
export type BatchInput = z.infer<typeof zBatchInput>;

/**
 * Stock that came in. The phone or browser makes the ids, so a receipt sent
 * twice over a bad network is kept once.
 */
export const zReceiptInput = z
  .strictObject({
    branchId: zId,
    id: zId,
    lines: z
      .array(
        z.strictObject({
          /**
           * The batch the goods are of, for a product that tracks batches
           * (design 7.6): its number, and the last day it may be sold, or
           * null for goods that do not expire. Absent for any other product.
           */
          batch: zBatchInput.nullable().default(null),
          /** What one of the unit cost, in pesewas. Null when it is not known. */
          cost: zMoney
            .refine((n) => n >= 0n, "Cannot be below zero")
            .nullable(),
          /** How many of the selling unit: "3" cartons is "3000". */
          count: positive,
          id: zId,
          unitId: zId,
        }),
      )
      .min(1)
      .max(200),
    note: zNote.nullable(),
    /** Who it came from, in the business's own words. */
    supplier: zNote.pipe(z.string().max(120)).nullable(),
  })
  .superRefine((receipt, ctx) => {
    const ids = receipt.lines.map((line) => line.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        message: "A line is there twice",
        path: ["lines"],
      });
  });
export type ReceiptInput = z.infer<typeof zReceiptInput>;

/** A change to stock by hand: more or less of one variant at one branch, and why. */
export const zAdjustmentInput = z
  .strictObject({
    branchId: zId,
    id: zId,
    note: zNote.nullable(),
    /** Signed thousandths of the base unit: "-2000" takes two away. */
    quantity: zQuantity.refine((n) => n !== 0n, "Cannot be nothing"),
    reason: z.enum(ADJUSTMENT_REASONS),
    variantId: zId,
  })
  .superRefine((adjustment, ctx) => {
    if (adjustment.reason === "OTHER" && !adjustment.note)
      ctx.addIssue({ code: "custom", message: "Say why", path: ["note"] });
  });
export type AdjustmentInput = z.infer<typeof zAdjustmentInput>;

/** The level a branch reorders a variant at; null for none. */
export const zThreshold = z.strictObject({
  branchId: zId,
  reorderAt: zQuantity
    .refine((n) => n >= 0n, "Cannot be below zero")
    .nullable(),
});

export const zStockFilter = z.strictObject({
  after: zId.optional(),
  branchId: zId,
  /** "1" lists only what is at or under its reorder level. */
  low: z.literal("1").optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const zMovementFilter = z.strictObject({
  after: zId.optional(),
  branchId: zId.optional(),
  type: z.enum(MOVEMENT_TYPES).optional(),
  variantId: zId.optional(),
});

/** One variant's stock at one branch. Cost and value only for who may see cost. */
export interface StockRow {
  averageCost?: null | string;
  baseUnit: string;
  low: boolean;
  onHand: string;
  product: string;
  productId: string;
  reorderAt: null | string;
  /** What the stock on hand cost, in pesewas; null where no cost is known. */
  value?: null | string;
  variant: null | string;
  variantId: string;
}

/** One line of the ledger: what moved, when, and what caused it. */
export interface MovementView {
  branchId: string;
  id: string;
  occurredAt: string;
  product: string;
  quantity: string;
  /** What caused it: "receipt", "adjustment", "sale", "import". */
  sourceId: string;
  sourceType: string;
  type: MovementType;
  unitCost?: null | string;
  variant: null | string;
  variantId: string;
}

export interface ReceiptLineView {
  /** The average cost at the branch after this line, for who may see cost. */
  averageCost?: null | string;
  baseQuantity: string;
  baseUnit: string;
  /** The batch it came in as, for a product that tracks batches. */
  batch: null | { expiresOn: null | string; id: string; number: string };
  cost: null | string;
  count: string;
  id: string;
  /** On hand at the branch after this line. */
  onHand: string;
  product: string;
  unit: string;
  variant: null | string;
  variantId: string;
}

export interface ReceiptView {
  branchId: string;
  /** Who recorded it, as the business knows them. */
  by: null | string;
  id: string;
  lines: ReceiptLineView[];
  note: null | string;
  receivedAt: string;
  supplier: null | string;
}

export interface ReceiptRow {
  branchId: string;
  by: null | string;
  id: string;
  lines: number;
  receivedAt: string;
  supplier: null | string;
}

const REASON_WORDS: Record<AdjustmentReason, string> = {
  CORRECTION: "Correcting a count",
  DAMAGE: "Damaged",
  EXPIRED: "Expired",
  OTHER: "Another reason",
  THEFT: "Stolen or missing",
};
export const reasonWord = (reason: AdjustmentReason): string =>
  REASON_WORDS[reason];

/** "36 piece", "2.5 kg", "-3 piece": a quantity beside what it is counted in. */
export const quantityWords = (wire: string, baseUnit: string): string =>
  `${Quantity.format(Quantity.fromWire(wire))} ${baseUnit}`;
