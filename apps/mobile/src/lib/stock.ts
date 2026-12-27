import {
  type AdjustmentReason,
  type BatchRow,
  batchWord,
  Money,
  type TransferLineView,
  type TransferRow,
  type TransferStatus,
  type TransferView,
  transferWord,
  type MovementView,
  newId,
  Quantity,
  type ReceiptView,
  type StockRow,
  type StocktakeRow,
  type StocktakeStatus,
  type StocktakeView,
  type DeliveryPayment,
  type RestockRow,
  type SupplierInputWire,
  type SupplierRow,
  type SupplierView,
} from "@omari/core";

import type { Session } from "./session";

/** A line of a receipt as it is typed on the phone. */
export interface ReceiptLineDraft {
  baseUnit: string;
  /** The batch's number as typed, for a product that tracks batches. */
  batch: string;
  /** Cedis one of the unit cost, as typed; empty when not known. */
  cost: string;
  /** How many of the unit, as typed. */
  count: string;
  /** The batch's last day as typed, YYYY-MM-DD; empty for goods that do not expire. */
  expiresOn: string;
  id: string;
  name: string;
  /** Whether the product keeps batches: then the line needs one. */
  tracksBatches: boolean;
  unit: { factor: string; id: string; name: string };
  /** What one cost the last time; null when it is not known or not theirs to see. */
  lastCost?: null | string;
  /** The new selling price as typed, in cedis; empty leaves it as it is. */
  price?: string;
  /** What one sells for now, in pesewas. */
  priceNow?: string;
}

/** Pesewas as they are typed: "1050.00". */
export const plainMoney = (wire: string): string =>
  Money.format(Money.fromWire(wire)).replace("GHS ", "").replaceAll(",", "");

/** What came in, as a line of the delivery: one of it, at what it last cost. */
export const restockLine = (item: RestockRow): ReceiptLineDraft => ({
  baseUnit: item.baseUnit,
  batch: "",
  cost: item.lastCost ? plainMoney(item.lastCost) : "",
  count: "1",
  expiresOn: "",
  id: newId(),
  lastCost: item.lastCost ?? null,
  name: item.name,
  price: "",
  priceNow: item.price,
  tracksBatches: item.tracksBatches,
  unit: { factor: item.factor, id: item.unitId, name: item.unit },
});

/** Puts an item on the delivery: one more of it, or a line of its own. Goods in batches may come as two. */
export function addRestock(
  lines: readonly ReceiptLineDraft[],
  item: RestockRow,
): ReceiptLineDraft[] {
  const held = lines.find((line) => line.unit.id === item.unitId);
  const count = held ? typed(Quantity.parse, held.count) : null;
  return held && count !== null && !item.tracksBatches
    ? lines.map((line) =>
        line === held
          ? { ...line, count: plainCount(Quantity.of(count + 1000n)) }
          : line,
      )
    : [...lines, restockLine(item)];
}
export const plainCount = (count: Quantity): string =>
  Quantity.format(count).replaceAll(",", "");

/** What a line cost altogether, in pesewas; null when its cost is not known. */
export function lineCost(line: ReceiptLineDraft): Money | null {
  const count = typed(Quantity.parse, line.count);
  const each = line.cost.trim() === "" ? null : typed(Money.parse, line.cost);
  return count === null || each === null ? null : Money.times(each, count);
}

/** This cost against the last, and what is made on each at the price asked. */
export function marginWords(line: ReceiptLineDraft): string[] {
  const cost = line.cost.trim() === "" ? null : typed(Money.parse, line.cost);
  if (cost === null) return [];
  const words: string[] = [];
  const abs = (n: bigint) => Money.format(Money.of(n < 0n ? -n : n));
  if (line.lastCost) {
    const moved = cost - Money.fromWire(line.lastCost);
    words.push(
      moved === 0n
        ? "It cost the same last time."
        : `${abs(moved)} ${moved > 0n ? "more" : "less"} than last time.`,
    );
  }
  const price = line.price?.trim()
    ? typed(Money.parse, line.price)
    : line.priceNow
      ? Money.fromWire(line.priceNow)
      : null;
  if (price !== null) {
    const made = price - cost;
    words.push(
      `You ${made < 0n ? "lose" : "make"} ${abs(made)} on each at ${Money.format(price)}.`,
    );
  }
  return words;
}

/** A date typed as YYYY-MM-DD that is a real day, or null. */
export function typedDay(text: string): null | string {
  const day = text.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const at = new Date(`${day}T00:00:00.000Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day
    ? null
    : day;
}

const typed = <T>(parse: (text: string) => T, text: string): null | T => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};

/** What is wrong with a receipt line as typed; empty when it reads. */
export function lineProblems(line: ReceiptLineDraft): {
  batch?: string;
  cost?: string;
  count?: string;
  expiresOn?: string;
  price?: string;
} {
  const count = typed(Quantity.parse, line.count);
  const each = line.cost.trim() === "" ? 0n : typed(Money.parse, line.cost);
  return {
    ...(count === null || count <= 0n
      ? { count: "Enter how many, such as 3 or 0.5." }
      : {}),
    ...(each === null || each < 0n
      ? { cost: "Enter what one cost, such as 100.00, or leave it empty." }
      : {}),
    ...(line.price?.trim() && (typed(Money.parse, line.price) ?? -1n) < 0n
      ? { price: "Enter what one sells for, such as 120.00." }
      : {}),
    ...(line.tracksBatches && line.batch.trim() === ""
      ? { batch: "Enter the batch number printed on the goods." }
      : {}),
    ...(line.tracksBatches &&
    line.expiresOn.trim() !== "" &&
    typedDay(line.expiresOn) === null
      ? { expiresOn: "Enter the date as year-month-day, such as 2027-03-31." }
      : {}),
  };
}

/** How many base units a typed count of a unit comes to, in words; null when it does not read. */
export function comesTo(
  line: Pick<ReceiptLineDraft, "baseUnit" | "count" | "unit">,
): null | string {
  const count = typed(Quantity.parse, line.count);
  if (count === null || count <= 0n) return null;
  const base = (count * BigInt(line.unit.factor) + 500n) / 1000n;
  return `${Quantity.format(Quantity.of(base))} ${line.baseUnit}`;
}

/**
 * The server's side of a business's stock, as the signed-in member (design
 * 7.5). Receiving and adjusting need the network for now; doing them
 * offline joins with the sync of stock operations (build plan 3.4).
 */
export function createStock(session: Pick<Session, "request">) {
  const at = (businessId: string, rest: string) =>
    `/businesses/${businessId}/stock${rest}`;
  const query = (values: Record<string, string | undefined>) => {
    const text = Object.entries(values)
      .filter(([, value]) => value)
      .map(([key, value]) => `${key}=${encodeURIComponent(value ?? "")}`)
      .join("&");
    return text ? `?${text}` : "";
  };
  return {
    /** Changes stock by hand. `id` is made once per try, so a retry is not a second change. */
    adjust: async (
      businessId: string,
      change: {
        branchId: string;
        id: string;
        note: null | string;
        /** Signed thousandths of the base unit. */
        quantity: string;
        reason: AdjustmentReason;
        variantId: string;
      },
    ) =>
      (await session.request(
        "POST",
        at(businessId, "/adjustments"),
        change,
      )) as { onHand: string },
    /** The batches a branch holds, by last day: all, one item's, or those close to their date. */
    batches: async (
      businessId: string,
      filter: {
        branchId: string;
        expired?: "1";
        variantId?: string;
        within?: string;
      },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `/batches${query(filter)}`),
      )) as { batches: BatchRow[]; more: boolean },
    list: async (
      businessId: string,
      filter: { after?: string; branchId: string; low?: "1"; search?: string },
    ) =>
      (await session.request("GET", at(businessId, query(filter)))) as {
        next: null | string;
        stock: StockRow[];
      },
    /** One item's stock, at each branch the member works at that has kept any. */
    item: async (businessId: string, variantId: string) =>
      (await session.request("GET", at(businessId, `/${variantId}`))) as {
        positions: ({ branchId: string } & StockRow)[];
      },
    movements: async (
      businessId: string,
      filter: { after?: string; branchId?: string; variantId?: string },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `/movements${query(filter)}`),
      )) as { movements: MovementView[]; next: null | string },
    /** Records what came in, from the lines as typed. `receiptId` is made once per form. */
    receive: async (
      businessId: string,
      receipt: {
        branchId: string;
        lines: readonly ReceiptLineDraft[];
        /** Cedis paid for it, as typed, and how. */
        paid: string;
        paidBy: DeliveryPayment;
        receiptId: string;
        reference: string;
        supplierId: null | string;
      },
    ) =>
      (await session.request("POST", at(businessId, "/receipts"), {
        branchId: receipt.branchId,
        id: receipt.receiptId,
        lines: receipt.lines.map((line) => ({
          cost:
            line.cost.trim() === ""
              ? null
              : Money.toWire(Money.parse(line.cost)),
          count: Quantity.toWire(Quantity.parse(line.count)),
          id: line.id,
          price: line.price?.trim()
            ? Money.toWire(Money.parse(line.price))
            : null,
          unitId: line.unit.id,
          ...(line.tracksBatches
            ? {
                batch: {
                  expiresOn: typedDay(line.expiresOn),
                  number: line.batch.trim(),
                },
              }
            : {}),
        })),
        note: null,
        paid: receipt.paid.trim()
          ? Money.toWire(Money.parse(receipt.paid))
          : null,
        paidBy: receipt.paid.trim() ? receipt.paidBy : null,
        reference: receipt.reference.trim() || null,
        supplierId: receipt.supplierId,
      })) as ReceiptView,
    /** What can come in at a branch, each way it is packed on its own line. */
    restock: async (businessId: string, branchId: string, search: string) =>
      (await session.request(
        "GET",
        at(
          businessId,
          `/restock${query({ branchId, search: search.trim() || undefined })}`,
        ),
      )) as { exact: boolean; items: RestockRow[] },
    suppliers: async (businessId: string) =>
      (await session.request("GET", `/businesses/${businessId}/suppliers`)) as {
        suppliers: SupplierRow[];
      },
    addSupplier: async (businessId: string, supplier: SupplierInputWire) =>
      (await session.request(
        "POST",
        `/businesses/${businessId}/suppliers`,
        supplier,
      )) as SupplierView,
    /** A manager calls a transfer back before it has arrived. */
    cancelTransfer: async (
      businessId: string,
      transferId: string,
      reason: string,
    ) =>
      (await session.request(
        "POST",
        at(businessId, `/transfers/${transferId}/cancel`),
        { reason },
      )) as TransferView,
    /** Confirms what arrived: only the lines that differ are named, each with why. */
    receiveTransfer: async (
      businessId: string,
      transferId: string,
      lines: readonly { count: string; id: string; reason: AdjustmentReason }[],
    ) =>
      (await session.request(
        "POST",
        at(businessId, `/transfers/${transferId}/receive`),
        { lines },
      )) as TransferView,
    /** Sends stock to another branch. `transferId` is made once per form. */
    sendTransfer: async (
      businessId: string,
      transfer: {
        fromBranchId: string;
        lines: readonly TransferLineDraft[];
        note: string;
        toBranchId: string;
        transferId: string;
      },
    ) =>
      (await session.request("POST", at(businessId, "/transfers"), {
        fromBranchId: transfer.fromBranchId,
        id: transfer.transferId,
        lines: transfer.lines.map((line) => ({
          batchId: line.batch?.id ?? null,
          count: Quantity.toWire(Quantity.parse(line.count)),
          id: line.id,
          unitId: line.unit.id,
        })),
        note: transfer.note.trim() || null,
        toBranchId: transfer.toBranchId,
      })) as TransferView,
    transfer: async (businessId: string, transferId: string) =>
      (await session.request(
        "GET",
        at(businessId, `/transfers/${transferId}`),
      )) as TransferView,
    /** Transfers out of and into a branch, newest first. */
    transfers: async (
      businessId: string,
      filter: { after?: string; branchId: string; status?: TransferStatus },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `/transfers${query(filter)}`),
      )) as { next: null | string; transfers: TransferRow[] },
    /** Ends a count without posting it. */
    cancelStocktake: async (
      businessId: string,
      stocktakeId: string,
      reason: string,
    ) =>
      (await session.request(
        "POST",
        at(businessId, `/stocktakes/${stocktakeId}/cancel`),
        { reason },
      )) as StocktakeView,
    /** Sends what the phone counted. Sent twice, it changes nothing. */
    countStocktake: async (
      businessId: string,
      stocktakeId: string,
      counts: readonly {
        batchId: null | string;
        counted: string;
        countedAt: string;
        variantId: string;
      }[],
    ) =>
      (await session.request(
        "PUT",
        at(businessId, `/stocktakes/${stocktakeId}/counts`),
        { counts },
      )) as StocktakeView,
    /** A manager posts the differences into stock. */
    postStocktake: async (businessId: string, stocktakeId: string) =>
      (await session.request(
        "POST",
        at(businessId, `/stocktakes/${stocktakeId}/post`),
        {},
      )) as StocktakeView,
    /** Starts a count at a branch. `id` is made once per form. */
    startStocktake: async (
      businessId: string,
      input: {
        branchId: string;
        categoryIds: string[];
        id: string;
        note: null | string;
      },
    ) =>
      (await session.request(
        "POST",
        at(businessId, "/stocktakes"),
        input,
      )) as StocktakeView,
    stocktake: async (businessId: string, stocktakeId: string) =>
      (await session.request(
        "GET",
        at(businessId, `/stocktakes/${stocktakeId}`),
      )) as StocktakeView,
    /** A branch's stocktakes, newest first. */
    stocktakes: async (
      businessId: string,
      filter: { after?: string; branchId: string; status?: StocktakeStatus },
    ) =>
      (await session.request(
        "GET",
        at(businessId, `/stocktakes${query(filter)}`),
      )) as { next: null | string; stocktakes: StocktakeRow[] },
    /** Counting is done: it goes to a manager. */
    submitStocktake: async (businessId: string, stocktakeId: string) =>
      (await session.request(
        "POST",
        at(businessId, `/stocktakes/${stocktakeId}/submit`),
        {},
      )) as StocktakeView,
    /** Takes expired stock of one batch off the book. `id` is made once per try. */
    writeOff: async (
      businessId: string,
      body: {
        batchId: string;
        branchId: string;
        id: string;
        note: null | string;
        /** Thousandths of the base unit. */
        quantity: string;
      },
    ) =>
      (await session.request("POST", at(businessId, "/write-offs"), body)) as {
        onHand: string;
      },
    setThreshold: async (
      businessId: string,
      variantId: string,
      level: { branchId: string; reorderAt: null | string },
    ) =>
      (await session.request(
        "PUT",
        at(businessId, `/${variantId}/threshold`),
        level,
      )) as { reorderAt: null | string },
  };
}

export type Stock = ReturnType<typeof createStock>;

/** A new line for a receipt, for a unit just picked. */
/** "Batch LOT-7, 6 piece. Expired 4 days ago": one batch in a line. */
export function batchLine(batch: BatchRow, today: string): string {
  return `${Quantity.format(Quantity.fromWire(batch.onHand))} ${batch.baseUnit}. ${batchWord(batch.expiresOn, today)}`;
}

/**
 * What was typed as how much to write off, in thousandths on the wire, or
 * null when it is not a count of what the batch holds.
 */
export function writeOffQuantity(text: string, held: string): null | string {
  const count = typed(Quantity.parse, text.trim());
  return count === null || count <= 0n || count > BigInt(held)
    ? null
    : Quantity.toWire(count);
}

/** "36 piece on hand, low at 40 piece": one item's stock in a line. */
export function stockLine(row: StockRow): string {
  const of = (wire: string) =>
    `${Quantity.format(Quantity.fromWire(wire))} ${row.baseUnit}`;
  return [
    `${of(row.onHand)} on hand`,
    row.reorderAt ? `low at ${of(row.reorderAt)}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** "1" while the owner shows the finer stock work in the app: kept by each pull. */
export const STOCK_TOOLS = "stock_tools";

/** A line of a transfer as it is typed on the phone. */
export interface TransferLineDraft {
  baseUnit: string;
  /** The batch it goes from, for a product that keeps batches; null for stock with none. */
  batch: null | { id: string; number: string };
  /** How many of the unit, as typed. */
  count: string;
  id: string;
  name: string;
  unit: { factor: string; id: string; name: string };
}

/** What is wrong with a transfer line as typed; empty when it reads. */
export function transferProblems(line: TransferLineDraft): { count?: string } {
  const count = typed(Quantity.parse, line.count);
  return count === null || count <= 0n
    ? { count: "Enter how many, such as 3 or 0.5." }
    : {};
}

/** "T-076417, Main shop to Kejetia": a transfer in a line. */
export const transferTitle = (
  row: Pick<TransferRow, "from" | "number" | "to">,
) => `${row.number}, ${row.from.name} to ${row.to.name}`;

/** "3 items. On its way": where a transfer stands, in a line. */
export const transferLine = (row: Pick<TransferRow, "lines" | "status">) =>
  `${String(row.lines)} ${row.lines === 1 ? "item" : "items"}. ${transferWord(row.status)}`;

/** "3 carton (72 piece)": what a line sent, the way it was packed. */
export function sentLine(line: TransferLineView): string {
  const of = (wire: string, unit: string) =>
    `${Quantity.format(Quantity.fromWire(wire))} ${unit}`;
  return line.count === line.baseQuantity
    ? of(line.count, line.unit)
    : `${of(line.count, line.unit)} (${of(line.baseQuantity, line.baseUnit)})`;
}

/**
 * What arrived, from what was typed against each line: the lines that
 * differ from what was sent, each with its reason, ready to send. Null
 * when a count does not read. A line left as sent is not named.
 */
export function arrivalLines(
  transfer: Pick<TransferView, "lines">,
  counts: Readonly<Record<string, string>>,
  reasons: Readonly<Record<string, AdjustmentReason>>,
): { count: string; id: string; reason: AdjustmentReason }[] | null {
  const lines = [];
  for (const line of transfer.lines) {
    const text = counts[line.id];
    if (text === undefined) continue;
    const count = typed(Quantity.parse, text.trim());
    if (count === null || count < 0n) return null;
    if (count === BigInt(line.count)) continue;
    lines.push({
      count: Quantity.toWire(count),
      id: line.id,
      reason: reasons[line.id] ?? "CORRECTION",
    });
  }
  return lines;
}
