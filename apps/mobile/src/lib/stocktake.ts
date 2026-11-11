import {
  type BatchRow,
  Quantity,
  type StocktakeView,
  toBaseQuantity,
} from "@omari/core";

import type { Db } from "./db/db";

import { getMeta, setMeta } from "./db/schema";

/*
 * Counting stock on the phone (design 7.8). Counts are kept in the phone's
 * own store the moment they are made, so counting needs no network, and
 * are sent to the server when there is one. The book is never here: the
 * count is blind.
 */

/** One count as the phone keeps it. */
export interface LocalCount {
  baseUnit: string;
  /** The batch counted, for a product whose batches the branch holds. */
  batch: null | { id: string; number: string };
  /** Thousandths of the base unit found. */
  counted: string;
  /** When the shelf was looked at. */
  countedAt: string;
  name: string;
  /** The server has this count as it stands. */
  sent: boolean;
  variantId: string;
}

/** The stocktake this phone is counting, with what it has counted. */
export interface CountSheet {
  /**
   * The batches the branch held when the phone last asked, by item: an
   * item with any is counted batch by batch.
   */
  batches: Record<
    string,
    { expiresOn: null | string; id: string; number: string }[]
  >;
  /** The categories the count covers; none is the whole branch. */
  categoryIds: string[];
  /** By item and batch. */
  counts: Record<string, LocalCount>;
  number: string;
  stocktakeId: string;
}

const SHEET = "stocktake_sheet";

export async function readSheet(db: Db): Promise<CountSheet | null> {
  const kept = await getMeta(db, SHEET);
  return kept ? (JSON.parse(kept) as CountSheet) : null;
}
export const writeSheet = (db: Db, sheet: CountSheet): Promise<void> =>
  setMeta(db, SHEET, JSON.stringify(sheet));

export const countKey = (variantId: string, batchId: null | string) =>
  `${variantId}|${batchId ?? ""}`;

/**
 * The sheet for a stocktake as the server describes it: what this phone
 * already counted for it is kept, and the batches are what the branch
 * holds now. A sheet for another stocktake is left behind.
 */
export function openSheet(
  kept: CountSheet | null,
  take: Pick<StocktakeView, "categories" | "id" | "number">,
  batches: readonly BatchRow[],
): CountSheet {
  const byItem: CountSheet["batches"] = {};
  for (const batch of batches)
    (byItem[batch.variantId] ??= []).push({
      expiresOn: batch.expiresOn,
      id: batch.id,
      number: batch.number,
    });
  return {
    batches: byItem,
    categoryIds: take.categories.map((one) => one.id),
    counts: kept?.stocktakeId === take.id ? kept.counts : {},
    number: take.number,
    stocktakeId: take.id,
  };
}

/**
 * What was typed against each way an item is packed, as thousandths of its
 * base unit: 2 cartons of 24 and 5 pieces is 53. An empty field counts
 * nothing. Null when a field does not read, or nothing was typed at all.
 */
export function typedCount(
  fields: readonly { factor: string; text: string }[],
): bigint | null {
  let total = 0n;
  let any = false;
  for (const field of fields) {
    const text = field.text.trim();
    if (text === "") continue;
    let count: Quantity;
    try {
      count = Quantity.parse(text);
    } catch {
      return null;
    }
    if (count < 0n) return null;
    any = true;
    total += toBaseQuantity(count, Quantity.of(BigInt(field.factor)));
  }
  return any ? total : null;
}

/**
 * Keeps a count. Counting the same thing again either adds to what was
 * found, for goods kept in two places, or replaces it.
 */
export function putCount(
  sheet: CountSheet,
  item: Pick<LocalCount, "baseUnit" | "batch" | "name" | "variantId">,
  counted: bigint,
  how: "add" | "replace",
  now: Date,
): CountSheet {
  const key = countKey(item.variantId, item.batch?.id ?? null);
  const before = how === "add" ? BigInt(sheet.counts[key]?.counted ?? "0") : 0n;
  return {
    ...sheet,
    counts: {
      ...sheet.counts,
      [key]: {
        ...item,
        counted: (before + counted).toString(),
        countedAt: now.toISOString(),
        sent: false,
      },
    },
  };
}

/** The counts the server does not have yet, as it takes them. */
export const unsentCounts = (sheet: CountSheet) =>
  Object.values(sheet.counts)
    .filter((one) => !one.sent)
    .map((one) => ({
      batchId: one.batch?.id ?? null,
      counted: one.counted,
      countedAt: one.countedAt,
      variantId: one.variantId,
    }));

/**
 * Marks what the server took. A count changed while it was on its way is
 * still to send: only one that stands as it was sent is marked.
 */
export function markSent(
  sheet: CountSheet,
  sent: readonly {
    batchId: null | string;
    countedAt: string;
    variantId: string;
  }[],
): CountSheet {
  const counts = { ...sheet.counts };
  for (const one of sent) {
    const key = countKey(one.variantId, one.batchId);
    const held = counts[key];
    if (held?.countedAt === one.countedAt)
      counts[key] = { ...held, sent: true };
  }
  return { ...sheet, counts };
}

/** How many items the sheet has counted: an item counted in three batches is one. */
export const countedItems = (sheet: CountSheet): number =>
  new Set(Object.values(sheet.counts).map((one) => one.variantId)).size;

/** "53 piece" or "53 piece, batch LOT-7": a count in a line. */
export const countLine = (count: LocalCount): string =>
  `${Quantity.format(Quantity.fromWire(count.counted))} ${count.baseUnit}${
    count.batch ? `, batch ${count.batch.number}` : ""
  }`;

/** Whether an item belongs in a count: kept in stock, and in its categories. */
export async function countable(
  db: Db,
  productId: string,
  categoryIds: readonly string[],
): Promise<"no" | "outside" | "yes"> {
  const product = await db.get<{ category_id: null | string; kind: string }>(
    "SELECT kind, category_id FROM products WHERE id = ?",
    [productId],
  );
  if (product?.kind !== "STOCKED") return "no";
  return categoryIds.length === 0 ||
    (product.category_id !== null && categoryIds.includes(product.category_id))
    ? "yes"
    : "outside";
}

/** How many items a count covers, from what the phone holds. */
export async function itemsCovered(
  db: Db,
  categoryIds: readonly string[],
): Promise<number> {
  const row = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM variants v JOIN products p ON p.id = v.product_id
     WHERE v.status = 'ACTIVE' AND p.status = 'ACTIVE' AND p.kind = 'STOCKED'
     ${categoryIds.length > 0 ? `AND p.category_id IN (${categoryIds.map(() => "?").join(", ")})` : ""}`,
    [...categoryIds],
  );
  return row?.n ?? 0;
}

/** The business's categories, in its own order. */
export const localCategories = (db: Db) =>
  db.all<{ id: string; name: string }>(
    "SELECT id, name FROM categories ORDER BY position, name COLLATE NOCASE",
  );

/**
 * Sends the counts the server does not have, 500 at a time, and marks what
 * it took. Returns how many were sent. A failure leaves the rest to send
 * later: nothing counted is ever dropped.
 */
export async function sendCounts(
  db: Db,
  send: (
    stocktakeId: string,
    counts: ReturnType<typeof unsentCounts>,
  ) => Promise<unknown>,
): Promise<number> {
  const sheet = await readSheet(db);
  if (!sheet) return 0;
  const waiting = unsentCounts(sheet);
  let sent = 0;
  for (let from = 0; from < waiting.length; from += 500) {
    const part = waiting.slice(from, from + 500);
    await send(sheet.stocktakeId, part);
    // Read again: something may have been counted while this was on its way.
    const now = await readSheet(db);
    if (now?.stocktakeId !== sheet.stocktakeId) return sent;
    await writeSheet(db, markSent(now, part));
    sent += part.length;
  }
  return sent;
}
