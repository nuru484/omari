import type { BatchRow } from "@omari/core";

import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import {
  countable,
  countedItems,
  countLine,
  type CountSheet,
  itemsCovered,
  markSent,
  openSheet,
  putCount,
  readSheet,
  sendCounts,
  typedCount,
  unsentCounts,
  writeSheet,
} from "./stocktake";

const take = { categories: [], id: "take-1", number: "C-000001" };
const milo = { baseUnit: "piece", batch: null, name: "Milo", variantId: "v1" };
const at = (minute: number) => new Date(Date.UTC(2026, 10, 11, 9, minute));
const batch = (id: string, variantId: string): BatchRow => ({
  baseUnit: "piece",
  branchId: "b1",
  expiresOn: "2027-03-31",
  id,
  number: `LOT-${id}`,
  onHand: "4000",
  product: "Milo",
  variant: null,
  variantId,
});

describe("what was typed as a count", () => {
  it("adds up each way the item is packed", () => {
    expect(
      typedCount([
        { factor: "24000", text: "2" },
        { factor: "1000", text: "5" },
      ]),
    ).toBe(53_000n);
    expect(typedCount([{ factor: "1000", text: "0.5" }])).toBe(500n);
    // Nothing on the shelf is a count too.
    expect(typedCount([{ factor: "1000", text: "0" }])).toBe(0n);
  });

  it("is not a count when nothing was typed or a field does not read", () => {
    expect(typedCount([{ factor: "1000", text: " " }])).toBeNull();
    expect(
      typedCount([
        { factor: "24000", text: "2" },
        { factor: "1000", text: "five" },
      ]),
    ).toBeNull();
    expect(typedCount([{ factor: "1000", text: "-1" }])).toBeNull();
  });
});

describe("the count sheet", () => {
  it("keeps what this phone counted for the same stocktake, and starts clean for another", () => {
    const first = putCount(
      openSheet(null, take, []),
      milo,
      3000n,
      "add",
      at(0),
    );
    const again = openSheet(first, take, [batch("7", "v2"), batch("8", "v2")]);
    expect(Object.keys(again.counts)).toHaveLength(1);
    expect(again.batches.v2?.map((one) => one.number)).toEqual([
      "LOT-7",
      "LOT-8",
    ]);
    expect(openSheet(first, { ...take, id: "take-2" }, []).counts).toEqual({});
  });

  it("adds to a count or replaces it, and sends it again either way", () => {
    let sheet: CountSheet = openSheet(null, take, []);
    sheet = putCount(sheet, milo, 3000n, "add", at(0));
    const sent = unsentCounts(sheet);
    expect(sent).toEqual([
      {
        batchId: null,
        counted: "3000",
        countedAt: at(0).toISOString(),
        variantId: "v1",
      },
    ]);
    sheet = markSent(sheet, sent);
    expect(unsentCounts(sheet)).toEqual([]);
    // More found in the store room.
    sheet = putCount(sheet, milo, 2000n, "add", at(5));
    expect(unsentCounts(sheet).map((one) => one.counted)).toEqual(["5000"]);
    sheet = putCount(sheet, milo, 4000n, "replace", at(6));
    expect(unsentCounts(sheet).map((one) => one.counted)).toEqual(["4000"]);
    expect(countLine(Object.values(sheet.counts)[0] as never)).toBe("4 piece");
  });

  it("does not mark a count sent that changed while it was on its way", () => {
    let sheet = putCount(openSheet(null, take, []), milo, 3000n, "add", at(0));
    const onItsWay = unsentCounts(sheet);
    sheet = putCount(sheet, milo, 1000n, "add", at(1));
    sheet = markSent(sheet, onItsWay);
    expect(unsentCounts(sheet).map((one) => one.counted)).toEqual(["4000"]);
  });

  it("counts an item once however many of its batches were counted", () => {
    let sheet = openSheet(null, take, []);
    const lot = (id: string) => ({
      ...milo,
      batch: { id, number: `LOT-${id}` },
    });
    sheet = putCount(sheet, lot("7"), 1000n, "add", at(0));
    sheet = putCount(sheet, lot("8"), 2000n, "add", at(1));
    sheet = putCount(
      sheet,
      { ...milo, name: "Rice", variantId: "v2" },
      1000n,
      "add",
      at(2),
    );
    expect(Object.keys(sheet.counts)).toHaveLength(3);
    expect(countedItems(sheet)).toBe(2);
    expect(countLine(sheet.counts["v1|7"] as never)).toBe(
      "1 piece, batch LOT-7",
    );
  });

  it("is kept in the phone's store", async () => {
    const db = await testDb();
    expect(await readSheet(db)).toBeNull();
    const sheet = putCount(
      openSheet(null, take, []),
      milo,
      3000n,
      "add",
      at(0),
    );
    await writeSheet(db, sheet);
    expect(await readSheet(db)).toEqual(sheet);
  });
});

describe("sending counts", () => {
  it("sends what the server lacks once, and keeps it when sending fails", async () => {
    const db = await testDb();
    expect(await sendCounts(db, () => Promise.resolve())).toBe(0);
    await writeSheet(
      db,
      putCount(openSheet(null, take, []), milo, 3000n, "add", at(0)),
    );
    await expect(
      sendCounts(db, () => Promise.reject(new Error("no network"))),
    ).rejects.toThrow("no network");
    const seen: string[] = [];
    const send = (stocktakeId: string, counts: { counted: string }[]) => {
      seen.push(`${stocktakeId} ${counts.map((one) => one.counted).join()}`);
      return Promise.resolve();
    };
    expect(await sendCounts(db, send)).toBe(1);
    expect(await sendCounts(db, send)).toBe(0);
    expect(seen).toEqual(["take-1 3000"]);
  });
});

describe("what a count covers", () => {
  it("is what is kept in stock, in the count's categories", async () => {
    const db = await testDb();
    const add = async (
      id: string,
      kind: string,
      category: null | string,
      status = "ACTIVE",
    ) => {
      await db.run(
        "INSERT INTO products (id, name, kind, category_id, status) VALUES (?, ?, ?, ?, ?)",
        [id, id, kind, category, status],
      );
      await db.run(
        "INSERT INTO variants (id, name, price, on_hand, product_id, base_unit, status) VALUES (?, ?, '450', '0', ?, 'piece', 'ACTIVE')",
        [id, id, id],
      );
    };
    await add("drinks", "STOCKED", "c1");
    await add("soap", "STOCKED", "c2");
    await add("loose", "STOCKED", null);
    await add("haircut", "SERVICE", "c1");
    await add("gone", "STOCKED", "c1", "ARCHIVED");
    expect(await itemsCovered(db, [])).toBe(3);
    expect(await itemsCovered(db, ["c1"])).toBe(1);
    expect(await countable(db, "drinks", [])).toBe("yes");
    expect(await countable(db, "drinks", ["c1"])).toBe("yes");
    expect(await countable(db, "soap", ["c1"])).toBe("outside");
    expect(await countable(db, "loose", ["c1"])).toBe("outside");
    expect(await countable(db, "haircut", [])).toBe("no");
    expect(await countable(db, "nothing", [])).toBe("no");
  });
});
