import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import {
  browseLocal,
  findBarcode,
  localCategories,
  searchLocal,
} from "./catalogue-local";
import type { Db } from "./db/db";

const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;

/** A phone holding `count` products, each sold by the piece and by a barcoded carton. */
async function phoneWith(count: number): Promise<Db> {
  const db = await testDb();
  await db.tx(async () => {
    for (let n = 1; n <= count; n++) {
      const name =
        n === 7 ? "Milo Tin 400g" : `Item ${String(n).padStart(4, "0")}`;
      await db.run(
        "INSERT INTO products (id, name, kind, status) VALUES (?, ?, 'STOCKED', 'ACTIVE')",
        [id(n), name],
      );
      await db.run(
        "INSERT INTO variants (id, name, price, on_hand, product_id, base_unit, status) VALUES (?, ?, '450', '12000', ?, 'piece', 'ACTIVE')",
        [id(n), name, id(n)],
      );
      await db.run(
        "INSERT INTO units (id, variant_id, name, factor, price, barcode, status) VALUES (?, ?, 'piece', '1000', '450', NULL, 'ACTIVE'), (?, ?, 'carton', '24000', '10000', ?, 'ACTIVE')",
        [
          id(n),
          id(n),
          id(n + 100_000),
          id(n),
          `600${String(n).padStart(10, "0")}`,
        ],
      );
    }
  });
  return db;
}

describe("finding what the phone holds", () => {
  it("finds the unit a barcode is on, with what it holds and costs here", async () => {
    const db = await phoneWith(20);
    expect(await findBarcode(db, " 6000000000007 ")).toEqual({
      barcode: "6000000000007",
      baseUnit: "piece",
      category: null,
      counted: 1,
      factor: "24000",
      imageUrl: null,
      name: "Milo Tin 400g",
      onHand: "12000",
      price: "10000",
      productId: id(7),
      taxCategoryId: null,
      unit: "carton",
      unitId: id(100_007),
      variantId: id(7),
    });
    expect(await findBarcode(db, "0000000000000")).toBeNull();
  });

  it("says what is not counted in stock, so the counter shows no count for it", async () => {
    const db = await phoneWith(3);
    await db.run("UPDATE products SET kind = 'RECIPE' WHERE id = ?", [id(2)]);
    await db.run("UPDATE products SET kind = 'UNTRACKED' WHERE id = ?", [
      id(3),
    ]);
    const found = await searchLocal(db, "item");
    expect(found.map((item) => item.counted)).toEqual([1, 0, 0]);
  });

  it("does not find what is archived", async () => {
    const db = await phoneWith(8);
    await db.run("UPDATE units SET status = 'ARCHIVED' WHERE id = ?", [
      id(100_007),
    ]);
    expect(await findBarcode(db, "6000000000007")).toBeNull();
    await db.run("UPDATE products SET status = 'ARCHIVED' WHERE id = ?", [
      id(3),
    ]);
    expect(await findBarcode(db, "6000000000003")).toBeNull();
    expect(await searchLocal(db, "item 0003")).toEqual([]);
  });

  it("searches by words in any order and any capitals, offering the smallest unit", async () => {
    const db = await phoneWith(20);
    const found = await searchLocal(db, "TIN milo");
    expect(found.map((item) => [item.name, item.unit, item.price])).toEqual([
      ["Milo Tin 400g", "piece", "450"],
    ]);
    expect(await searchLocal(db, "  ")).toEqual([]);
    expect(await searchLocal(db, "100%")).toEqual([]);
    expect(await searchLocal(db, "item", 5)).toHaveLength(5);
  });

  it("lays the shelf out by category, offering only those with something to sell", async () => {
    const db = await phoneWith(4);
    await db.run(
      "INSERT INTO categories (id, name, position) VALUES ('c2', 'Drinks', 2), ('c1', 'Tins', 1), ('c3', 'Empty', 0)",
    );
    await db.run("UPDATE products SET category_id = 'c1' WHERE id = ?", [
      id(1),
    ]);
    await db.run("UPDATE products SET category_id = 'c2' WHERE id = ?", [
      id(2),
    ]);

    expect(await localCategories(db)).toEqual([
      { id: "c1", name: "Tins" },
      { id: "c2", name: "Drinks" },
    ]);
    expect(await browseLocal(db)).toHaveLength(4);
    const tins = await browseLocal(db, "c1");
    expect(tins.map((item) => [item.productId, item.category])).toEqual([
      [id(1), "Tins"],
    ]);
  });

  it("looks a barcode up among two thousand products in well under a second", async () => {
    const db = await phoneWith(2000);
    const started = performance.now();
    for (let n = 1; n <= 200; n++)
      await findBarcode(db, `600${String(n * 10).padStart(10, "0")}`);
    const each = (performance.now() - started) / 200;
    // The design allows a second from scan to basket; the read is a sliver of it.
    expect(each).toBeLessThan(20);
    const typed = performance.now();
    expect(await searchLocal(db, "item 19")).toHaveLength(50);
    expect(performance.now() - typed).toBeLessThan(200);
  });
});
