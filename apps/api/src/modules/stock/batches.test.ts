import {
  newId,
  type ReceiptView,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { caller } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Batches and expiry in the ledger (design 7.6, build plan 5.1, scenario
 * S16): goods come in as batches, a sale takes the batch that expires
 * first, a return goes back where it came from, and a batch never holds
 * less than nothing.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const day = (offset: number) =>
  new Date(Date.now() + offset * 24 * 3_600_000).toISOString().slice(0, 10);

/** A shop whose one product tracks batches, with `loose` pieces on hand that have none. */
async function batchShop(loose = 0n) {
  const shop = await createDemoShop(opsDb);
  const variant = await opsDb.variant.findFirstOrThrow({
    where: { id: shop.variantId },
  });
  await opsDb.product.update({
    data: { tracksBatches: true },
    where: {
      businessId_id: { businessId: shop.businessId, id: variant.productId },
    },
  });
  // The demo shop opens with 20 pieces: take them down to what the test wants.
  await ownerOf(shop)
    .post(`/businesses/${shop.businessId}/stock/adjustments`, {
      branchId: shop.branchId,
      id: newId(),
      note: null,
      quantity: (loose - 20_000n).toString(),
      reason: "CORRECTION",
      variantId: shop.variantId,
    })
    .expect(201);
  return shop;
}

/** Pieces received as a batch: its number, how many, and its last day. */
const receive = (
  shop: DemoShop,
  lines: { expiresOn: null | string; number: string; pieces: number }[],
) =>
  ownerOf(shop).post(`/businesses/${shop.businessId}/stock/receipts`, {
    branchId: shop.branchId,
    id: newId(),
    lines: lines.map((line) => ({
      batch: { expiresOn: line.expiresOn, number: line.number },
      cost: "300",
      count: String(line.pieces * 1000),
      id: newId(),
      unitId: shop.variantId,
    })),
    note: null,
    supplier: null,
  });

let seq = 0;
/** A cash sale of `count` units that each hold `factor` of the base unit. */
async function sell(shop: DemoShop, count: string, factor = "1000") {
  seq++;
  const total = String((4500n * BigInt(count) * BigInt(factor)) / 1_000_000n);
  const record: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count,
        discount: "0",
        factor,
        id: newId(),
        lineTotal: total,
        name: "Milo 400g",
        unitId: null,
        unitPrice: String((4500n * BigInt(factor)) / 1000n),
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `B7-${String(800_000 + seq)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: total, id: newId(), method: "CASH", reference: null }],
    total,
  };
  const pushed = await ownerOf(shop)
    .post("/sync/push", {
      ops: [
        {
          occurredAt: new Date().toISOString(),
          opId: newId(),
          payload: record,
          schemaVersion: 2,
          seq,
          type: "sale.record",
        },
      ],
    })
    .expect(200);
  expect((pushed.body as { results: SyncOpResult[] }).results[0]).toMatchObject(
    { status: "APPLIED" },
  );
  return record;
}

/** What the branch holds: in all, and batch by batch under each batch's number. */
const held = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findFirstOrThrow({
      where: { variantId: shop.variantId },
    });
    const batches = await tx.stockBatchPosition.findMany({
      include: { batch: { select: { number: true } } },
      where: { variantId: shop.variantId },
    });
    return {
      batches: Object.fromEntries(
        batches.map((one) => [one.batch.number, one.onHand]),
      ),
      onHand: position.onHand,
    };
  });
/** Where a sold line came from, as batch numbers and quantities, in the order taken. */
const takenFor = (shop: DemoShop, saleLineId: string) =>
  withTenant(shop.businessId, async (tx) => {
    const rows = await tx.saleLineAllocation.findMany({
      include: { batch: { select: { expiresOn: true, number: true } } },
      where: { saleLineId },
    });
    // No batch first, then by last day, goods that do not expire last.
    const order = (row: (typeof rows)[number]) =>
      row.batch === null
        ? Number.NEGATIVE_INFINITY
        : (row.batch.expiresOn?.getTime() ?? Number.POSITIVE_INFINITY);
    return rows
      .sort((a, b) => order(a) - order(b))
      .map((one) => [one.batch?.number ?? null, one.quantity]);
  });
const movementsOf = (shop: DemoShop, sourceLineId: string) =>
  withTenant(shop.businessId, async (tx) =>
    (
      await tx.stockMovement.findMany({
        include: { batch: { select: { number: true } } },
        where: { sourceLineId },
      })
    )
      .map((one) => [one.type, one.batch?.number ?? null, one.quantity])
      .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
  );
const flagsOf = async (shop: DemoShop, saleId: string) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: saleId } }),
    )
  ).flags;
const giveBack = (shop: DemoShop, sale: SaleRecord2Wire, count: string) =>
  ownerOf(shop).post(`/sales/${sale.saleId}/returns`, {
    id: newId(),
    lines: [
      {
        count,
        id: newId(),
        restock: true,
        saleLineId: sale.lines[0]?.id ?? "",
      },
    ],
    note: null,
    overrideId: null,
    reason: "CHANGED_MIND",
    refunds: [
      {
        amount: String(
          (BigInt(sale.total) * BigInt(count)) /
            BigInt(sale.lines[0]?.count ?? "1"),
        ),
        id: newId(),
        method: "CASH",
      },
    ],
  });

describe("a carton sold across batches (S16)", () => {
  it("takes the batch that expires first, then the next, in two movements, and a return restores both", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(120), number: "A", pieces: 10 },
      { expiresOn: day(210), number: "B", pieces: 50 },
    ]).expect(201);
    expect(await held(shop)).toEqual({
      batches: { A: 10_000n, B: 50_000n },
      onHand: 60_000n,
    });

    // One carton of 24.
    const sale = await sell(shop, "1000", "24000");
    const lineId = sale.lines[0]?.id ?? "";
    expect(await takenFor(shop, lineId)).toEqual([
      ["A", 10_000n],
      ["B", 14_000n],
    ]);
    expect(await movementsOf(shop, lineId)).toEqual([
      ["SALE", "A", -10_000n],
      ["SALE", "B", -14_000n],
    ]);
    expect(await held(shop)).toEqual({
      batches: { A: 0n, B: 36_000n },
      onHand: 36_000n,
    });
    expect(await flagsOf(shop, sale.saleId)).toEqual([]);

    await giveBack(shop, sale, "1000").expect(201);
    expect(await held(shop)).toEqual({
      batches: { A: 10_000n, B: 50_000n },
      onHand: 60_000n,
    });
  });

  it("puts part of a return back into the last batch taken first, and never more than was taken", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(30), number: "A", pieces: 4 },
      { expiresOn: day(60), number: "B", pieces: 20 },
    ]).expect(201);
    const sale = await sell(shop, "10000");
    expect(await held(shop)).toMatchObject({ batches: { A: 0n, B: 14_000n } });

    // Seven of the ten come back: six were B's, so B fills first, then A.
    await giveBack(shop, sale, "5000").expect(201);
    expect(await held(shop)).toMatchObject({ batches: { A: 0n, B: 19_000n } });
    await giveBack(shop, sale, "2000").expect(201);
    expect(await held(shop)).toEqual({
      batches: { A: 1000n, B: 20_000n },
      onHand: 21_000n,
    });
    // Three are left to return, and no more.
    expect((await giveBack(shop, sale, "4000")).status).toBe(409);
    await giveBack(shop, sale, "3000").expect(201);
    expect(await held(shop)).toEqual({
      batches: { A: 4000n, B: 20_000n },
      onHand: 24_000n,
    });
  });
});

describe("which stock a sale takes", () => {
  it("takes stock with no batch first, goods that do not expire last, and says when it sold past a date or past the batches", async () => {
    const shop = await batchShop(3000n);
    await receive(shop, [
      { expiresOn: null, number: "KEEPS", pieces: 5 },
      { expiresOn: day(-2), number: "OLD", pieces: 4 },
      { expiresOn: day(40), number: "SOON", pieces: 6 },
    ]).expect(201);

    // Three loose, then SOON; nothing flagged.
    const first = await sell(shop, "7000");
    expect(await takenFor(shop, first.lines[0]?.id ?? "")).toEqual([
      [null, 3000n],
      ["SOON", 4000n],
    ]);
    expect(await flagsOf(shop, first.saleId)).toEqual([]);

    // The rest of SOON, then what does not expire: still nothing expired.
    const second = await sell(shop, "6000");
    expect(await takenFor(shop, second.lines[0]?.id ?? "")).toEqual([
      ["SOON", 2000n],
      ["KEEPS", 4000n],
    ]);
    expect(await flagsOf(shop, second.saleId)).toEqual([]);

    // One good piece is left: the sale already happened, so stock past its
    // date goes with it, and is said.
    const third = await sell(shop, "3000");
    expect(await takenFor(shop, third.lines[0]?.id ?? "")).toEqual([
      ["OLD", 2000n],
      ["KEEPS", 1000n],
    ]);
    expect(await flagsOf(shop, third.saleId)).toEqual(["EXPIRED_STOCK"]);

    // More than every batch holds: the rest leaves with no batch.
    const fourth = await sell(shop, "5000");
    expect(await takenFor(shop, fourth.lines[0]?.id ?? "")).toEqual([
      [null, 3000n],
      ["OLD", 2000n],
    ]);
    expect(await flagsOf(shop, fourth.saleId)).toEqual([
      "BATCH_SHORT",
      "EXPIRED_STOCK",
      "NEGATIVE_STOCK",
    ]);
    expect(await held(shop)).toEqual({
      batches: { KEEPS: 0n, OLD: 0n, SOON: 0n },
      onHand: -3000n,
    });
    const raised = await withTenant(shop.businessId, (tx) =>
      tx.stockException.findMany({ orderBy: { id: "asc" } }),
    );
    expect(raised.map((one) => one.kind)).toEqual(
      expect.arrayContaining([
        "EXPIRED_STOCK_SOLD",
        "BATCH_SHORT",
        "NEGATIVE_STOCK",
      ]),
    );
  });

  it("keeps every batch at or above nothing when two sales take the same goods at once", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(10), number: "A", pieces: 5 },
      { expiresOn: day(20), number: "B", pieces: 5 },
    ]).expect(201);
    await Promise.all([
      sell(shop, "4000"),
      sell(shop, "4000"),
      sell(shop, "4000"),
    ]);
    const after = await held(shop);
    expect(after.onHand).toBe(-2000n);
    expect(after.batches).toEqual({ A: 0n, B: 0n });
    // Each batch's position is the sum of its own movements.
    const sums = await withTenant(shop.businessId, (tx) =>
      tx.stockMovement.groupBy({
        _sum: { quantity: true },
        by: ["batchId"],
        orderBy: { batchId: "asc" },
        where: { batchId: { not: null }, variantId: shop.variantId },
      }),
    );
    expect(sums.map((one) => one._sum.quantity)).toEqual([0n, 0n]);
  });

  it("leaves a product that tracks no batches exactly as it was", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await sell(shop, "2000");
    expect(await takenFor(shop, sale.lines[0]?.id ?? "")).toEqual([]);
    expect(await movementsOf(shop, sale.lines[0]?.id ?? "")).toEqual([
      ["SALE", null, -2000n],
    ]);
    expect(await held(shop)).toEqual({ batches: {}, onHand: 18_000n });
  });
});

describe("receiving a batch", () => {
  it("needs a batch for a product that tracks them, and takes none for one that does not", async () => {
    const shop = await batchShop();
    const bare = await ownerOf(shop).post(
      `/businesses/${shop.businessId}/stock/receipts`,
      {
        branchId: shop.branchId,
        id: newId(),
        lines: [
          { cost: null, count: "1000", id: newId(), unitId: shop.variantId },
        ],
        note: null,
        supplier: null,
      },
    );
    expect(bare.status).toBe(400);
    for (const batch of [
      { expiresOn: day(10), number: "  " },
      { expiresOn: "next March", number: "A" },
      { expiresOn: day(10), number: "x".repeat(61) },
    ])
      expect(
        (
          await ownerOf(shop).post(
            `/businesses/${shop.businessId}/stock/receipts`,
            {
              branchId: shop.branchId,
              id: newId(),
              lines: [
                {
                  batch,
                  cost: null,
                  count: "1000",
                  id: newId(),
                  unitId: shop.variantId,
                },
              ],
              note: null,
              supplier: null,
            },
          )
        ).status,
      ).toBe(400);

    const plain = await createDemoShop(opsDb);
    expect(
      (await receive(plain, [{ expiresOn: day(10), number: "A", pieces: 1 }]))
        .status,
    ).toBe(400);
    expect(await held(shop)).toEqual({ batches: {}, onHand: 0n });
  });

  it("adds to a batch already on record, and refuses the same number with another last day", async () => {
    const shop = await batchShop();
    const first = await receive(shop, [
      { expiresOn: day(90), number: "LOT-7", pieces: 12 },
    ]).expect(201);
    expect((first.body as ReceiptView).lines[0]?.batch).toMatchObject({
      expiresOn: day(90),
      number: "LOT-7",
    });
    await receive(shop, [
      { expiresOn: day(90), number: "LOT-7", pieces: 8 },
    ]).expect(201);
    expect(await held(shop)).toEqual({
      batches: { "LOT-7": 20_000n },
      onHand: 20_000n,
    });
    const other = await receive(shop, [
      { expiresOn: day(91), number: "LOT-7", pieces: 1 },
    ]);
    expect(other.status).toBe(400);
    expect(await held(shop)).toMatchObject({ onHand: 20_000n });
    const batches = await withTenant(shop.businessId, (tx) =>
      tx.batch.findMany(),
    );
    expect(batches).toHaveLength(1);
    // What one piece cost when the batch first came in, kept for reference.
    expect(batches[0]?.unitCost).toBe(300_000n);
  });
});
