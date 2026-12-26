import {
  checkSaleRecord,
  Money,
  newId,
  type PayState,
  Quantity,
  type SaleRecord2Wire,
  type SaleRecordWire,
  type SyncOpWire,
  type TenderMethod,
  zSaleRecord,
} from "@omari/core";

import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";
import { ACTIVE_STAFF } from "./staff";

export interface Variant {
  id: string;
  name: string;
  /** Thousandths, as a string of digits. */
  onHand: string;
  /** Pesewas, as a string of digits. */
  price: string;
}

export interface LocalSale {
  id: string;
  number: string;
  occurredAt: string;
  /** Where a digital sale's payment stands, by the server's last word. Null for cash. */
  payState: PayState | null;
  /** What the sale's QR carries. Null for cash. */
  payToken: string | null;
  /** What the receipt's link ends in. Null for a sale made before receipts. */
  receiptToken: string | null;
  rejectCode: string | null;
  /** What it was of, as the shop's own list says it; null for an amount alone. */
  items: null | { first: string; more: number };
  /** How it was paid, in the order it was. */
  methods: TenderMethod[];
  /** Who made it, as this phone knows them. */
  seller: string | null;
  /**
   * waiting: on this phone only. synced: the server has it. held: the
   * server keeps it for a manager to accept. rejected: a person must look.
   */
  sync: "held" | "rejected" | "synced" | "waiting";
  total: string;
}

export interface BasketItem {
  /** Thousandths, as a string of digits. */
  quantity: string;
  variantId: string;
}

type Method = "CASH" | "QR";
type Draft<M extends Method> = Omit<SaleRecordWire, "tenders"> & {
  tenders: [{ amount: string; id: string; method: M }];
};

/**
 * Builds a sale from the basket: prices from the phone's catalogue, the
 * next number from the device's counter. Call it inside a transaction, so
 * the counter moves with whatever the caller saves. A number is used once
 * even when its sale is not kept: gaps are allowed (design 4.7).
 */
export async function draftSale<M extends Method>(
  db: Db,
  deviceCode: string,
  basket: readonly BasketItem[],
  method: M,
  now: Date,
): Promise<Draft<M>> {
  const lines: SaleRecordWire["lines"] = [];
  for (const item of basket) {
    const variant = await db.get<{ name: string; price: string }>(
      "SELECT name, price FROM variants WHERE id = ?",
      [item.variantId],
    );
    if (!variant) throw new Error("That product is not on this phone");
    const quantity = Quantity.fromWire(item.quantity);
    const unitPrice = Money.fromWire(variant.price);
    lines.push({
      id: newId(now.getTime()),
      variantId: item.variantId,
      name: variant.name,
      quantity: Quantity.toWire(quantity),
      unitPrice: Money.toWire(unitPrice),
      lineTotal: Money.toWire(Money.times(unitPrice, quantity)),
    });
  }
  const total = Money.toWire(
    Money.sum(lines.map((line) => Money.fromWire(line.lineTotal))),
  );
  const counter = Number((await getMeta(db, "sale_counter")) ?? "0") + 1;
  await setMeta(db, "sale_counter", String(counter));
  // Whoever is active on the phone made the sale (design 6.2). Before
  // anyone has unlocked it, the sale names nobody and the server takes the
  // person signed in.
  const staffId = await getMeta(db, ACTIVE_STAFF);
  return {
    saleId: newId(now.getTime()),
    ...(staffId ? { staffId } : {}),
    number: `${deviceCode}-${String(counter).padStart(6, "0")}`,
    lines,
    tenders: [{ id: newId(now.getTime()), method, amount: total }],
    total,
  };
}

/** Saves a sale and its lines. Call it inside a transaction. */
export async function saveSale(
  db: Db,
  record: Draft<Method>,
  occurredAt: string,
  digital?: { payToken: string },
): Promise<LocalSale> {
  await db.run(
    "INSERT INTO sales (id, number, total, occurred_at, sync, pay_state, pay_token) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      record.saleId,
      record.number,
      record.total,
      occurredAt,
      digital ? "synced" : "waiting",
      digital ? "PAYABLE" : null,
      digital?.payToken ?? null,
    ],
  );
  for (const line of record.lines)
    await db.run(
      "INSERT INTO sale_lines (id, sale_id, variant_id, name, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        line.id,
        record.saleId,
        line.variantId,
        line.name,
        line.quantity,
        line.unitPrice,
        line.lineTotal,
      ],
    );
  return {
    id: record.saleId,
    items: record.lines[0]
      ? { first: record.lines[0].name, more: record.lines.length - 1 }
      : null,
    methods: record.tenders.map((tender) => tender.method),
    number: record.number,
    occurredAt,
    payState: digital ? "PAYABLE" : null,
    payToken: digital?.payToken ?? null,
    receiptToken: null,
    rejectCode: null,
    seller: null,
    sync: digital ? "synced" : "waiting",
    total: record.total,
  };
}

/**
 * Records a cash sale on this phone, online or not: the sale, its lines and
 * the operation that will carry it to the server are saved together, so a
 * sale the cashier saw complete is never lost (design 7.10). The price is
 * read from the phone's catalogue inside the same transaction.
 */
export async function recordCashSale(
  db: Db,
  deviceCode: string,
  basket: readonly BasketItem[],
  now: Date = new Date(),
): Promise<LocalSale> {
  return db.tx(async () => {
    const record = await draftSale(db, deviceCode, basket, "CASH", now);
    // The same checks the server runs, before anything is saved.
    const mismatch = checkSaleRecord(zSaleRecord.parse(record));
    if (mismatch) throw new Error(mismatch);
    const occurredAt = now.toISOString();
    const sale = await saveSale(db, record, occurredAt);
    await db.run(
      "INSERT INTO ops (op_id, type, schema_version, occurred_at, payload) VALUES (?, 'sale.record', 1, ?, ?)",
      [newId(now.getTime()), occurredAt, JSON.stringify(record)],
    );
    return sale;
  });
}

/** The operations waiting to be pushed, oldest first. */
export async function queuedOps(db: Db, limit = 100): Promise<SyncOpWire[]> {
  const rows = await db.all<{
    occurred_at: string;
    op_id: string;
    payload: string;
    schema_version: number;
    seq: number;
    type: string;
  }>("SELECT * FROM ops ORDER BY seq LIMIT ?", [limit]);
  return rows.map((row) => ({
    opId: row.op_id,
    seq: row.seq,
    type: row.type,
    schemaVersion: row.schema_version,
    occurredAt: row.occurred_at,
    payload: JSON.parse(row.payload) as unknown,
  }));
}

/** When the oldest operation still on this phone was made, or null with nothing waiting. */
export async function oldestQueued(db: Db): Promise<null | string> {
  const row = await db.get<{ occurred_at: string }>(
    "SELECT occurred_at FROM ops ORDER BY seq LIMIT 1",
  );
  return row?.occurred_at ?? null;
}

/** How long anything may wait on a phone before the phone says so (design 7.10). */
const REMIND_AFTER_MS = 24 * 60 * 60_000;

/** Whether sales made more than a day ago are still only on this phone. */
export async function unsyncedTooLong(
  db: Db,
  now: Date = new Date(),
): Promise<boolean> {
  const oldest = await oldestQueued(db);
  return (
    oldest !== null &&
    now.getTime() - new Date(oldest).getTime() > REMIND_AFTER_MS
  );
}

/** The sales a person must look at: held for a manager, or refused by the server. Newest first. */
export const attentionSales = async (db: Db): Promise<LocalSale[]> =>
  (await listSales(db, 500)).filter(
    (sale) => sale.sync === "held" || sale.sync === "rejected",
  );

export async function countQueued(db: Db): Promise<number> {
  const row = await db.get<{ n: number }>("SELECT count(*) AS n FROM ops");
  return row?.n ?? 0;
}

export async function readSale(db: Db, id: string): Promise<LocalSale | null> {
  return (await listSales(db, 1, id))[0] ?? null;
}

/** Newest first. */
export async function listSales(
  db: Db,
  limit = 100,
  id: string | null = null,
): Promise<LocalSale[]> {
  const rows = await db.all<{
    id: string;
    number: string;
    occurred_at: string;
    pay_state: PayState | null;
    pay_token: string | null;
    receipt_token: string | null;
    record: string | null;
    reject_code: string | null;
    seller: string | null;
    sync: LocalSale["sync"];
    total: string;
  }>(
    "SELECT s.*, m.name AS seller FROM sales s LEFT JOIN staff m ON m.id = s.staff_id WHERE ? IS NULL OR s.id = ? ORDER BY s.occurred_at DESC, s.number DESC LIMIT ?",
    [id, id, limit],
  );
  return rows.map((row) => {
    const record = row.record
      ? (JSON.parse(row.record) as SaleRecord2Wire)
      : null;
    const first = record?.lines[0]?.name;
    return {
      id: row.id,
      items: first
        ? { first, more: record.lines.length - 1 }
        : record?.note
          ? { first: record.note, more: 0 }
          : null,
      methods: [
        ...new Set((record?.tenders ?? []).map((tender) => tender.method)),
      ],
      number: row.number,
      occurredAt: row.occurred_at,
      payState: row.pay_state,
      payToken: row.pay_token,
      receiptToken: row.receipt_token,
      rejectCode: row.reject_code,
      seller: row.seller,
      sync: row.sync,
      total: row.total,
    };
  });
}

/**
 * What this phone sells. Stock is the server's last figure less what this
 * phone has sold and not yet synced, so the count on screen is honest
 * between syncs.
 */
export async function listVariants(db: Db): Promise<Variant[]> {
  const [variants, unsynced] = await Promise.all([
    // What is in use: not archived, of a product not archived, with a way
    // to sell it. A row held from before the catalogue was pulled has no
    // product yet and stays sellable.
    db.all<{ id: string; name: string; on_hand: string; price: string }>(
      "SELECT v.id, v.name, v.price, v.on_hand FROM variants v LEFT JOIN products p ON p.id = v.product_id WHERE v.status = 'ACTIVE' AND (v.product_id IS NULL OR (p.status = 'ACTIVE' AND EXISTS (SELECT 1 FROM units u WHERE u.variant_id = v.id AND u.status = 'ACTIVE'))) ORDER BY v.name COLLATE NOCASE",
    ),
    db.all<{ quantity: string; variant_id: string }>(
      "SELECT l.variant_id, l.quantity FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.sync = 'waiting'",
    ),
  ]);
  const sold = new Map<string, bigint>();
  for (const line of unsynced)
    sold.set(
      line.variant_id,
      (sold.get(line.variant_id) ?? 0n) + BigInt(line.quantity),
    );
  return variants.map((variant) => ({
    id: variant.id,
    name: variant.name,
    onHand: (BigInt(variant.on_hand) - (sold.get(variant.id) ?? 0n)).toString(),
    price: variant.price,
  }));
}
