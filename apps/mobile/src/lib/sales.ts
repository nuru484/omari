import {
  checkSaleRecord,
  Money,
  newId,
  Quantity,
  type SaleRecordWire,
  type SyncOpWire,
  zSaleRecord,
} from "@omari/core";

import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";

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
  rejectCode: string | null;
  /** waiting: on this phone only. synced: the server has it. rejected: a person must look. */
  sync: "waiting" | "synced" | "rejected";
  total: string;
}

export interface BasketItem {
  /** Thousandths, as a string of digits. */
  quantity: string;
  variantId: string;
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
    const record: SaleRecordWire = {
      saleId: newId(now.getTime()),
      number: `${deviceCode}-${String(counter).padStart(6, "0")}`,
      lines,
      tenders: [{ id: newId(now.getTime()), method: "CASH", amount: total }],
      total,
    };
    // The same checks the server runs, before anything is saved.
    const mismatch = checkSaleRecord(zSaleRecord.parse(record));
    if (mismatch) throw new Error(mismatch);

    const occurredAt = now.toISOString();
    await setMeta(db, "sale_counter", String(counter));
    await db.run(
      "INSERT INTO sales (id, number, total, occurred_at) VALUES (?, ?, ?, ?)",
      [record.saleId, record.number, total, occurredAt],
    );
    for (const line of lines)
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
    await db.run(
      "INSERT INTO ops (op_id, type, schema_version, occurred_at, payload) VALUES (?, 'sale.record', 1, ?, ?)",
      [newId(now.getTime()), occurredAt, JSON.stringify(record)],
    );
    return {
      id: record.saleId,
      number: record.number,
      occurredAt,
      rejectCode: null,
      sync: "waiting",
      total,
    };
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

export async function countQueued(db: Db): Promise<number> {
  const row = await db.get<{ n: number }>("SELECT count(*) AS n FROM ops");
  return row?.n ?? 0;
}

/** Newest first. */
export async function listSales(db: Db, limit = 100): Promise<LocalSale[]> {
  const rows = await db.all<{
    id: string;
    number: string;
    occurred_at: string;
    reject_code: string | null;
    sync: LocalSale["sync"];
    total: string;
  }>("SELECT * FROM sales ORDER BY occurred_at DESC, number DESC LIMIT ?", [
    limit,
  ]);
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    occurredAt: row.occurred_at,
    rejectCode: row.reject_code,
    sync: row.sync,
    total: row.total,
  }));
}

/**
 * What this phone sells. Stock is the server's last figure less what this
 * phone has sold and not yet synced, so the count on screen is honest
 * between syncs.
 */
export async function listVariants(db: Db): Promise<Variant[]> {
  const [variants, unsynced] = await Promise.all([
    db.all<{ id: string; name: string; on_hand: string; price: string }>(
      "SELECT id, name, price, on_hand FROM variants ORDER BY name",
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
