import { checkSaleRecord, zSaleRecord, zSyncOp } from "@omari/core";
import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import type { Db } from "./db/db";
import { listSales, listVariants, queuedOps, recordCashSale } from "./sales";

const MILO = "01900000-0000-7000-8000-000000000001";
const RICE = "01900000-0000-7000-8000-000000000002";

async function shopDb(): Promise<Db> {
  const db = await testDb();
  await db.run(
    "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000'), (?, 'Rice 5kg', '12050', '3000')",
    [MILO, RICE],
  );
  return db;
}
const at = new Date("2026-11-10T09:30:00.000Z");

describe("recordCashSale", () => {
  it("saves the sale, its lines and one queued operation together", async () => {
    const db = await shopDb();
    const sale = await recordCashSale(
      db,
      "K7",
      [
        { variantId: MILO, quantity: "2000" },
        { variantId: RICE, quantity: "1000" },
      ],
      at,
    );
    expect(sale).toMatchObject({ number: "K7-000001", total: "21050" });

    const ops = await queuedOps(db);
    expect(ops).toHaveLength(1);
    const op = zSyncOp.parse(ops[0]);
    expect(op).toMatchObject({ type: "sale.record", schemaVersion: 1, seq: 1 });
    expect(op.occurredAt).toBe(at.toISOString());
    const record = zSaleRecord.parse(op.payload);
    expect(record.saleId).toBe(sale.id);
    expect(checkSaleRecord(record)).toBeNull();
    expect(record.tenders).toEqual([
      expect.objectContaining({ amount: 21050n, method: "CASH" }),
    ]);

    expect(await listSales(db)).toEqual([
      expect.objectContaining({
        id: sale.id,
        number: "K7-000001",
        sync: "waiting",
        total: "21050",
      }),
    ]);
  });

  it("numbers sales in order and never reuses a number", async () => {
    const db = await shopDb();
    const basket = [{ variantId: MILO, quantity: "1000" }];
    const first = await recordCashSale(db, "K7", basket, at);
    const second = await recordCashSale(db, "K7", basket, at);
    expect([first.number, second.number]).toEqual(["K7-000001", "K7-000002"]);
    expect((await queuedOps(db)).map((op) => op.seq)).toEqual([1, 2]);
  });

  it("takes the price from the phone's catalogue, not from the screen", async () => {
    const db = await shopDb();
    const sale = await recordCashSale(
      db,
      "K7",
      [{ variantId: RICE, quantity: "250" }],
      at,
    );
    // 120.50 x 0.25 = 30.125, rounded half up to the pesewa.
    expect(sale.total).toBe("3013");
  });

  it("shows stock less what this phone has sold and not yet synced", async () => {
    const db = await shopDb();
    await recordCashSale(db, "K7", [{ variantId: MILO, quantity: "2000" }], at);
    const variants = await listVariants(db);
    expect(variants.find((v) => v.id === MILO)?.onHand).toBe("18000");
    expect(variants.find((v) => v.id === RICE)?.onHand).toBe("3000");
  });

  it("refuses an empty basket, an unknown product and a quantity that is not positive, and saves nothing", async () => {
    const db = await shopDb();
    await expect(recordCashSale(db, "K7", [], at)).rejects.toThrow();
    await expect(
      recordCashSale(
        db,
        "K7",
        [{ variantId: newUnknown, quantity: "1000" }],
        at,
      ),
    ).rejects.toThrow();
    await expect(
      recordCashSale(db, "K7", [{ variantId: MILO, quantity: "0" }], at),
    ).rejects.toThrow();
    await expect(
      recordCashSale(db, "K7", [{ variantId: MILO, quantity: "1.5" }], at),
    ).rejects.toThrow();
    expect(await listSales(db)).toEqual([]);
    expect(await queuedOps(db)).toEqual([]);
    // A refused sale does not burn a number.
    const sale = await recordCashSale(
      db,
      "K7",
      [{ variantId: MILO, quantity: "1000" }],
      at,
    );
    expect(sale.number).toBe("K7-000001");
  });
});

const newUnknown = "01900000-0000-7000-8000-00000000ffff";
