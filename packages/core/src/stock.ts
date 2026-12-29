import { z } from "zod";

import { Cost, Money, Quantity } from "./amounts";
import { zId, zMoney, zQuantity } from "./schemas";
import { DELIVERY_PAYMENTS, type DeliveryPayment } from "./suppliers";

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
          /** What one sells for from now on. Null leaves the price as it is. */
          price: zMoney
            .refine((n) => n >= 0n, "Cannot be below zero")
            .nullable()
            .default(null),
          unitId: zId,
        }),
      )
      .min(1)
      .max(200),
    note: zNote.nullable(),
    /** What was paid for it, in pesewas, and how. Null when nobody said. */
    paid: zMoney
      .refine((n) => n >= 0n, "Cannot be below zero")
      .nullable()
      .default(null),
    paidBy: z.enum(DELIVERY_PAYMENTS).nullable().default(null),
    /** The day it came, as YYYY-MM-DD. Null is today. */
    receivedOn: z.iso.date().nullable().default(null),
    /** The number on the supplier's invoice or waybill. */
    reference: zNote
      .pipe(z.string().max(60))
      .transform((text) => text || null)
      .nullable()
      .default(null),
    /** Who it came from, as an app that knows no suppliers types it. */
    supplier: zNote.pipe(z.string().max(120)).nullable().default(null),
    supplierId: zId.nullable().default(null),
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
    /** The batch the change is to, for a product that tracks batches. Absent for stock with no batch. */
    batchId: zId.nullable().default(null),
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
  /** What was paid and how: for who may see cost, or who recorded it. */
  paid?: null | string;
  paidBy?: DeliveryPayment | null;
  receivedAt: string;
  /** The day it came, which may be before it was recorded. */
  receivedOn: string;
  reference: null | string;
  supplier: null | string;
  supplierId: null | string;
}

/** What a delivery cost altogether, of the lines whose cost was given. */
export const deliveryTotal = (
  lines: readonly Pick<ReceiptLineView, "cost" | "count">[],
): Money =>
  Money.sum(
    lines.map((line) =>
      line.cost
        ? Money.times(Money.fromWire(line.cost), Quantity.fromWire(line.count))
        : Money.of(0n),
    ),
  );

export interface ReceiptRow {
  branchId: string;
  by: null | string;
  id: string;
  lines: number;
  receivedAt: string;
  receivedOn: string;
  reference: null | string;
  supplier: null | string;
  supplierId: null | string;
  /** What it cost altogether, for whoever may see cost. */
  total?: string;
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

/** How close a batch is to its last day. */
export type BatchState = "EXPIRED" | "KEEPS" | "OK" | "SOON";

/**
 * Where a batch stands on a day (design 7.6): past its last day, within
 * `soonDays` of it, good for longer, or goods that do not expire. `days`
 * is how many are left, below nothing once it is past. Both dates are
 * YYYY-MM-DD in Ghana, which keeps UTC.
 */
export function batchState(
  expiresOn: null | string,
  today: string,
  soonDays = 30,
): { days: null | number; state: BatchState } {
  if (expiresOn === null) return { days: null, state: "KEEPS" };
  const days = Math.round(
    (Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86_400_000,
  );
  return {
    days,
    state: days < 0 ? "EXPIRED" : days <= soonDays ? "SOON" : "OK",
  };
}

/** In plain words: "Expired 3 days ago", "Expires today", "Expires in 12 days". */
export function batchWord(expiresOn: null | string, today: string): string {
  const { days } = batchState(expiresOn, today);
  if (days === null) return "Does not expire";
  if (days < 0)
    return `Expired ${String(-days)} ${days === -1 ? "day" : "days"} ago`;
  if (days === 0) return "Expires today";
  return `Expires in ${String(days)} ${days === 1 ? "day" : "days"}`;
}

/** A batch at a branch. Quantities in thousandths of the base unit. */
export interface BatchRow {
  baseUnit: string;
  branchId: string;
  /** The last day it may be sold, as YYYY-MM-DD; null for goods that do not expire. */
  expiresOn: null | string;
  id: string;
  number: string;
  onHand: string;
  product: string;
  /**
   * What the stock held of it cost, in pesewas, at what the batch cost when
   * it first came in: for who may see cost, and null where no cost is known.
   */
  value?: null | string;
  variant: null | string;
  variantId: string;
}

export const zBatchFilter = z.strictObject({
  branchId: zId,
  /** Only batches past their last day. */
  expired: z.literal("1").optional(),
  variantId: zId.optional(),
  /** Only batches whose last day is within so many days, the expired among them. */
  within: z.coerce.number().int().min(0).max(366).optional(),
});

/** Expired stock taken off the book, batch by batch (design 7.6). */
export const zWriteOffInput = z.strictObject({
  batchId: zId,
  branchId: zId,
  /** Made by whoever writes it off, so sending it twice writes off once. */
  id: zId,
  note: zNote.nullable(),
  /** Thousandths of the base unit to take off: "3000" is three. */
  quantity: positive,
});
export type WriteOffInput = z.infer<typeof zWriteOffInput>;

/** A batch's last day put right, when it was entered wrongly. */
export const zBatchCorrection = z.strictObject({
  expiresOn: z.iso.date().nullable(),
});

/** A sale that took goods from a batch, for "who bought batch X". */
export interface BatchBuyerRow {
  /** The customer on the sale, where one was recorded and the reader may see customers. */
  customer: null | { name: string; phone: string };
  occurredAt: string;
  /** Thousandths of the base unit of this batch on the sale. */
  quantity: string;
  sale: { id: string; number: string };
}

/** What a counter asks before selling: would any of this take stock past its date? */
export const zExpiryCheck = z.strictObject({
  lines: z
    .array(z.strictObject({ quantity: positive, variantId: zId }))
    .min(1)
    .max(200),
});

export const TRANSFER_STATUSES = ["SENT", "RECEIVED", "CANCELLED"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

const TRANSFER_WORDS: Record<TransferStatus, string> = {
  CANCELLED: "Called back",
  RECEIVED: "Received",
  SENT: "On its way",
};
export const transferWord = (status: TransferStatus): string =>
  TRANSFER_WORDS[status];

/**
 * Stock sent from one branch to another (design 7.7). Each line is counted
 * the way it is packed, a carton as a carton, and names its batch where
 * the product keeps batches. `id` is made by whoever sends it, so sending
 * it twice sends once.
 */
export const zTransferInput = z
  .strictObject({
    fromBranchId: zId,
    id: zId,
    lines: z
      .array(
        z.strictObject({
          /** The batch sent, for a product that tracks batches; null for stock with no batch. */
          batchId: zId.nullable().default(null),
          /** How many of the selling unit: "3" cartons is "3000". */
          count: positive,
          id: zId,
          unitId: zId,
        }),
      )
      .min(1)
      .max(200),
    note: zNote.nullable(),
    toBranchId: zId,
  })
  .superRefine((transfer, ctx) => {
    if (transfer.fromBranchId === transfer.toBranchId)
      ctx.addIssue({
        code: "custom",
        message: "Choose another branch to send to",
        path: ["toBranchId"],
      });
    const ids = transfer.lines.map((line) => line.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        message: "A line is there twice",
        path: ["lines"],
      });
  });
export type TransferInput = z.infer<typeof zTransferInput>;

/**
 * What arrived, for the lines that differ from what was sent: how many of
 * the line's own unit, and why. A line not named arrived as sent.
 */
export const zTransferReceive = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        /** How many of the line's selling unit arrived, in thousandths. Nothing is "0". */
        count: zQuantity.refine((n) => n >= 0n, "Cannot be below zero"),
        id: zId,
        reason: z.enum(ADJUSTMENT_REASONS),
      }),
    )
    .max(200)
    .default([]),
});
export type TransferReceive = z.infer<typeof zTransferReceive>;

/** A manager calls a transfer back before it arrives, saying why. */
export const zTransferCancel = z.strictObject({
  reason: z.string().trim().min(3).max(300),
});

export const zTransferFilter = z.strictObject({
  after: zId.optional(),
  /** Transfers out of or into this branch. */
  branchId: zId.optional(),
  status: z.enum(TRANSFER_STATUSES).optional(),
});

/** A transfer in a list. */
export interface TransferRow {
  closedAt: null | string;
  from: { id: string; name: string };
  id: string;
  lines: number;
  number: string;
  sentAt: string;
  status: TransferStatus;
  to: { id: string; name: string };
}

/** One item on a transfer. Quantities in thousandths. */
export interface TransferLineView {
  baseQuantity: string;
  baseUnit: string;
  batch: null | { expiresOn: null | string; id: string; number: string };
  /** How many of the selling unit were sent. */
  count: string;
  id: string;
  product: string;
  /** Why what arrived differs from what was sent. */
  reason: AdjustmentReason | null;
  /** Thousandths of the base unit the destination found; null until it has. */
  received: null | string;
  unit: string;
  variant: null | string;
  variantId: string;
}

/** A transfer, whole. */
export interface TransferView extends Omit<TransferRow, "lines"> {
  cancelReason: null | string;
  /** Who confirmed it at the destination, or called it back. */
  closedBy: null | string;
  lines: TransferLineView[];
  note: null | string;
  sentBy: null | string;
}

export const STOCKTAKE_STATUSES = [
  "COUNTING",
  "IN_REVIEW",
  "POSTED",
  "CANCELLED",
] as const;
export type StocktakeStatus = (typeof STOCKTAKE_STATUSES)[number];

const STOCKTAKE_WORDS: Record<StocktakeStatus, string> = {
  CANCELLED: "Cancelled",
  COUNTING: "Counting",
  IN_REVIEW: "Waiting for review",
  POSTED: "Posted",
};
export const stocktakeWord = (status: StocktakeStatus): string =>
  STOCKTAKE_WORDS[status];

/**
 * A count of what a branch holds (design 7.8): the whole branch, or only
 * the categories named. `id` is made by whoever starts it, so starting it
 * twice starts one.
 */
export const zStocktakeInput = z.strictObject({
  branchId: zId,
  /** The categories to count; none is the whole branch. */
  categoryIds: z.array(zId).max(50).default([]),
  id: zId,
  note: zNote.nullable().default(null),
});
export type StocktakeInput = z.infer<typeof zStocktakeInput>;

/**
 * What was counted, sent from the phone that counted it. One count an item,
 * or one a batch for a product that keeps batches. `countedAt` is when the
 * shelf was looked at: the book is read as it stood then, so selling goes
 * on during a count. A later count of the same thing replaces an earlier one.
 */
export const zStocktakeCounts = z
  .strictObject({
    counts: z
      .array(
        z.strictObject({
          /** The batch counted; null for stock with no batch. */
          batchId: zId.nullable().default(null),
          /** Thousandths of the base unit found. Nothing is "0". */
          counted: zQuantity.refine((n) => n >= 0n, "Cannot be below zero"),
          countedAt: z.iso.datetime(),
          variantId: zId,
        }),
      )
      .min(1)
      .max(500),
  })
  .superRefine((input, ctx) => {
    const keys = input.counts.map(
      (one) => `${one.variantId}|${one.batchId ?? ""}`,
    );
    if (new Set(keys).size !== keys.length)
      ctx.addIssue({
        code: "custom",
        message: "An item is there twice",
        path: ["counts"],
      });
  });
export type StocktakeCounts = z.infer<typeof zStocktakeCounts>;

export const zStocktakeCancel = z.strictObject({
  reason: z.string().trim().min(3).max(300),
});

export const zStocktakeFilter = z.strictObject({
  after: zId.optional(),
  branchId: zId.optional(),
  status: z.enum(STOCKTAKE_STATUSES).optional(),
});

/** A stocktake in a list. */
export interface StocktakeRow {
  branch: { id: string; name: string };
  /** When it was posted or cancelled. */
  closedAt: null | string;
  /** How many counts it holds. */
  counted: number;
  id: string;
  number: string;
  startedAt: string;
  status: StocktakeStatus;
  /** The whole branch, not only some categories. */
  whole: boolean;
}

/** One count. Quantities in thousandths of the base unit. */
export interface StocktakeLineView {
  baseUnit: string;
  batch: null | { expiresOn: null | string; id: string; number: string };
  counted: string;
  countedAt: string;
  countedBy: null | string;
  /**
   * What the book said at the moment of the count, the difference, and what
   * the difference is worth at cost (signed pesewas; null with no cost on
   * record). Only for someone who may post: counting is blind.
   */
  figures?: { book: string; value: null | string; variance: string };
  id: string;
  product: string;
  /**
   * The made-to-order items whose recipe in force uses this one, where the
   * count differs from the book: a recipe that is wrong shows up as an
   * ingredient that never matches (design 7.7). Only with the figures.
   */
  usedIn?: { name: string; variantId: string }[];
  variant: null | string;
  variantId: string;
}

/** A stocktake, whole. */
export interface StocktakeView extends StocktakeRow {
  cancelReason: null | string;
  /** The categories it covers; none is the whole branch. */
  categories: { id: string; name: string }[];
  closedBy: null | string;
  /** How many items it covers in all. */
  inScope: number;
  /** The first 500: for someone who may post, the largest differences first. */
  lines: StocktakeLineView[];
  /** There are more lines than are listed here. */
  more: boolean;
  note: null | string;
  /**
   * The reader counted every line, in a business with others who count
   * stock: posting your own count is allowed, and worth a second look.
   */
  soleCounter: boolean;
  startedBy: null | string;
  submittedAt: null | string;
  /**
   * What the count found, over every line: how many differ from the book,
   * and what was found missing and extra at cost, in pesewas. Only for
   * someone who may post.
   */
  summary?: { differ: number; down: string; matched: number; up: string };
}

const unsigned = (wire: string) =>
  wire.startsWith("-") ? wire.slice(1) : wire;

/** "2 piece short", "3 piece over" or "Matches the book": a count against the book. */
export function stocktakeDifference(
  line: Pick<StocktakeLineView, "baseUnit" | "figures">,
): string {
  const variance = line.figures?.variance ?? "0";
  return variance === "0"
    ? "Matches the book"
    : `${Quantity.format(Quantity.fromWire(unsigned(variance)))} ${line.baseUnit} ${
        variance.startsWith("-") ? "short" : "over"
      }`;
}

/** What a difference is worth at cost, as "GHS 6.00"; empty where it matches or no cost is known. */
export function stocktakeWorth(
  line: Pick<StocktakeLineView, "figures">,
): string {
  const value = line.figures?.value;
  return !value || line.figures?.variance === "0"
    ? ""
    : Money.format(Money.fromWire(unsigned(value)));
}

/** What a count found, in a sentence or two. */
export function stocktakeFound(
  summary: NonNullable<StocktakeView["summary"]>,
): string {
  const counts = (n: number) => `${String(n)} ${n === 1 ? "count" : "counts"}`;
  if (summary.differ === 0)
    return `All ${counts(summary.matched)} match the book.`;
  const worth = [
    summary.down === "0"
      ? null
      : `${Money.format(Money.fromWire(summary.down))} short`,
    summary.up === "0"
      ? null
      : `${Money.format(Money.fromWire(summary.up))} over`,
  ].filter(Boolean);
  return `${counts(summary.differ)} ${summary.differ === 1 ? "differs" : "differ"} from the book${
    worth.length > 0 ? `, at cost ${worth.join(" and ")}` : ""
  }. ${counts(summary.matched)} ${summary.matched === 1 ? "matches" : "match"}.`;
}
