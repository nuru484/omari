import {
  type BatchBuyerRow,
  type BatchRow,
  newId,
  type ReceiptView,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { caller, signedUp } from "../../../test/person";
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
async function sell(
  shop: DemoShop,
  count: string,
  factor = "1000",
  customerId: null | string = null,
) {
  seq++;
  const total = String((4500n * BigInt(count) * BigInt(factor)) / 1_000_000n);
  const record: SaleRecord2Wire = {
    customerId,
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

describe("working with batches", () => {
  const at = (shop: DemoShop, rest: string) =>
    `/businesses/${shop.businessId}/stock${rest}`;
  const listed = async (shop: DemoShop, query = "") =>
    (
      (
        await ownerOf(shop)
          .get(at(shop, `/batches?branchId=${shop.branchId}${query}`))
          .expect(200)
      ).body as { batches: BatchRow[] }
    ).batches;
  const batchId = async (shop: DemoShop, number: string) =>
    (
      await withTenant(shop.businessId, (tx) =>
        tx.batch.findFirstOrThrow({ where: { number } }),
      )
    ).id;
  /** Someone else working at the shop, in the role given. */
  async function colleague(shop: DemoShop, role: "CASHIER" | "STOCK_KEEPER") {
    const person = await signedUp(app);
    const id = newId();
    await opsDb.membership.create({
      data: {
        businessId: shop.businessId,
        id,
        name: role,
        personId: person.personId,
        role,
      },
    });
    return { ...person, membershipId: id };
  }

  it("lists what a branch holds by last day, and what is past its date or close to it", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: null, number: "KEEPS", pieces: 5 },
      { expiresOn: day(200), number: "LATER", pieces: 5 },
      { expiresOn: day(-3), number: "GONE", pieces: 5 },
      { expiresOn: day(12), number: "SOON", pieces: 5 },
    ]).expect(201);
    const all = await listed(shop);
    expect(all.map((one) => one.number)).toEqual([
      "GONE",
      "SOON",
      "LATER",
      "KEEPS",
    ]);
    expect(all[0]).toMatchObject({
      branchId: shop.branchId,
      expiresOn: day(-3),
      onHand: "5000",
      variantId: shop.variantId,
    });
    expect((await listed(shop, "&within=30")).map((one) => one.number)).toEqual(
      ["GONE", "SOON"],
    );
    expect((await listed(shop, "&expired=1")).map((one) => one.number)).toEqual(
      ["GONE"],
    );
    // A batch sold out is no longer held.
    await sell(shop, "5000");
    expect((await listed(shop)).map((one) => one.number)).not.toContain("SOON");
    // Another business's branch opens nothing.
    const other = await createDemoShop(opsDb);
    expect(
      (await ownerOf(other).get(at(shop, `/batches?branchId=${shop.branchId}`)))
        .status,
    ).toBe(404);
    await ownerOf(shop).get(at(shop, "/batches")).expect(400);
  });

  it("writes off expired stock a batch at a time, once, for a manager", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(-1), number: "GONE", pieces: 6 },
      { expiresOn: day(30), number: "GOOD", pieces: 6 },
    ]).expect(201);
    const gone = await batchId(shop, "GONE");
    const input = {
      batchId: gone,
      branchId: shop.branchId,
      id: newId(),
      note: "Found at the back of the shelf",
      quantity: "4000",
    };
    const cashier = await colleague(shop, "CASHIER");
    const keeper = await colleague(shop, "STOCK_KEEPER");
    expect((await cashier.as.post(at(shop, "/write-offs"), input)).status).toBe(
      403,
    );
    expect((await keeper.as.post(at(shop, "/write-offs"), input)).status).toBe(
      403,
    );
    // More than it holds, and a batch still good, are refused.
    await ownerOf(shop)
      .post(at(shop, "/write-offs"), {
        ...input,
        id: newId(),
        quantity: "6001",
      })
      .expect(400);
    expect(
      (
        await ownerOf(shop).post(at(shop, "/write-offs"), {
          ...input,
          batchId: await batchId(shop, "GOOD"),
          id: newId(),
        })
      ).status,
    ).toBe(409);
    expect(await held(shop)).toMatchObject({ onHand: 12_000n });

    const done = await ownerOf(shop)
      .post(at(shop, "/write-offs"), input)
      .expect(201);
    expect(done.body).toEqual({ onHand: "2000" });
    // Sent again, it is the same write-off.
    await ownerOf(shop).post(at(shop, "/write-offs"), input).expect(201);
    expect(await held(shop)).toEqual({
      batches: { GONE: 2000n, GOOD: 6000n },
      onHand: 8000n,
    });
    expect(await movementsOf(shop, input.id)).toEqual([
      ["EXPIRY_WRITE_OFF", "GONE", -4000n],
    ]);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "stock.written_off", businessId: shop.businessId },
    });
    expect(audit).not.toBeNull();
  });

  it("puts a wrong last day right, which changes what sells first and nothing already sold", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(20), number: "A", pieces: 5 },
      { expiresOn: day(40), number: "B", pieces: 5 },
    ]).expect(201);
    const before = await sell(shop, "2000");
    expect(await takenFor(shop, before.lines[0]?.id ?? "")).toEqual([
      ["A", 2000n],
    ]);

    // B's date was typed wrongly: it is the one that goes first.
    const b = await batchId(shop, "B");
    const cashier = await colleague(shop, "CASHIER");
    expect(
      (await cashier.as.put(at(shop, `/batches/${b}`), { expiresOn: day(5) }))
        .status,
    ).toBe(403);
    await ownerOf(shop)
      .put(at(shop, `/batches/${b}`), { expiresOn: "soon" })
      .expect(400);
    const fixed = await ownerOf(shop)
      .put(at(shop, `/batches/${b}`), { expiresOn: day(5) })
      .expect(200);
    expect(fixed.body).toEqual({ expiresOn: day(5) });
    const after = await sell(shop, "2000");
    expect(await takenFor(shop, after.lines[0]?.id ?? "")).toEqual([
      ["B", 2000n],
    ]);
    expect(await takenFor(shop, before.lines[0]?.id ?? "")).toEqual([
      ["A", 2000n],
    ]);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "batch.expiry_corrected", resourceId: b },
    });
    expect([audit.before, audit.after]).toEqual([
      { expiresOn: day(40) },
      { expiresOn: day(5) },
    ]);
    expect(
      (
        await ownerOf(shop).put(at(shop, `/batches/${newId()}`), {
          expiresOn: null,
        })
      ).status,
    ).toBe(404);
  });

  it("changes one batch by hand, and never below what it holds", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(30), number: "A", pieces: 5 },
    ]).expect(201);
    const a = await batchId(shop, "A");
    const adjust = (change: object) =>
      ownerOf(shop).post(at(shop, "/adjustments"), {
        batchId: a,
        branchId: shop.branchId,
        id: newId(),
        note: null,
        quantity: "-2000",
        reason: "DAMAGE",
        variantId: shop.variantId,
        ...change,
      });
    await adjust({}).expect(201);
    expect(await held(shop)).toEqual({ batches: { A: 3000n }, onHand: 3000n });
    await adjust({ quantity: "-3001" }).expect(400);
    // A batch of something else is not this variant's.
    const other = await batchShop();
    await receive(other, [{ expiresOn: null, number: "Z", pieces: 1 }]).expect(
      201,
    );
    await adjust({ batchId: await batchId(other, "Z") }).expect(400);
    expect(await held(shop)).toEqual({ batches: { A: 3000n }, onHand: 3000n });
  });

  it("says who bought a batch, with the customer where the sale has one and the reader may see customers", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(30), number: "RECALL", pieces: 10 },
    ]).expect(201);
    const customerId = newId();
    await withTenant(shop.businessId, (tx) =>
      tx.customer.create({
        data: {
          businessId: shop.businessId,
          id: customerId,
          name: "Kwame Mensah",
          phone: "+233201234567",
        },
      }),
    );
    const walkIn = await sell(shop, "2000");
    const named = await sell(shop, "3000", "1000", customerId);
    const id = await batchId(shop, "RECALL");
    const buyers = async (who: ReturnType<typeof ownerOf>) =>
      (
        (await who.get(at(shop, `/batches/${id}/buyers`)).expect(200)).body as {
          buyers: BatchBuyerRow[];
        }
      ).buyers;
    expect(await buyers(ownerOf(shop))).toMatchObject([
      {
        customer: { name: "Kwame Mensah", phone: "020 123 4567" },
        quantity: "3000",
        sale: { id: named.saleId, number: named.number },
      },
      { customer: null, quantity: "2000", sale: { id: walkIn.saleId } },
    ]);
    // A stock keeper sees the sales, not who the customers are.
    const keeper = await colleague(shop, "STOCK_KEEPER");
    expect((await buyers(keeper.as)).map((one) => one.customer)).toEqual([
      null,
      null,
    ]);
    expect(
      (await ownerOf(shop).get(at(shop, `/batches/${newId()}/buyers`))).status,
    ).toBe(404);
  });
});

describe("stock past its date at the counter", () => {
  it("is told to a counter that asks before it sells", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(-1), number: "GONE", pieces: 5 },
      { expiresOn: day(30), number: "GOOD", pieces: 2 },
    ]).expect(201);
    const check = async (quantity: string) =>
      (
        (
          await ownerOf(shop)
            .post("/sales/expiry-check", {
              lines: [{ quantity, variantId: shop.variantId }],
            })
            .expect(200)
        ).body as { expired: string[] }
      ).expired;
    expect(await check("2000")).toEqual([]);
    expect(await check("2001")).toEqual([shop.variantId]);
    // A product that tracks no batches never has any.
    const plain = await createDemoShop(opsDb);
    const none = await ownerOf(plain)
      .post("/sales/expiry-check", {
        lines: [{ quantity: "99000", variantId: plain.variantId }],
      })
      .expect(200);
    expect(none.body).toEqual({ expired: [] });
    await ownerOf(shop).post("/sales/expiry-check", { lines: [] }).expect(400);
  });

  it("stops a cashier's mobile money sale online, and lets a manager's through", async () => {
    const shop = await batchShop();
    await receive(shop, [
      { expiresOn: day(-1), number: "GONE", pieces: 5 },
    ]).expect(201);
    const person = await signedUp(app);
    const cashier = newId();
    await opsDb.membership.create({
      data: {
        businessId: shop.businessId,
        id: cashier,
        name: "Esi",
        personId: person.personId,
        role: "CASHIER",
      },
    });
    const digital = (staffId?: string) => ({
      customerId: null,
      kind: "BASKET",
      lines: [
        {
          count: "2000",
          discount: "0",
          factor: "1000",
          id: newId(),
          lineTotal: "9000",
          name: "Milo 400g",
          unitId: shop.variantId,
          unitPrice: "4500",
          variantId: shop.variantId,
        },
      ],
      note: null,
      number: `B7-${String(900_000 + ++seq)}`,
      overrideId: null,
      saleId: newId(),
      sellAnyway: false,
      ...(staffId ? { staffId } : {}),
      tenders: [{ amount: "9000", id: newId(), method: "QR", reference: null }],
      total: "9000",
    });
    const refused = await ownerOf(shop).post(
      "/sales/digital",
      digital(cashier),
    );
    expect([refused.status, (refused.body as { code: string }).code]).toEqual([
      409,
      "EXPIRED_STOCK",
    ]);
    expect(await withTenant(shop.businessId, (tx) => tx.sale.count())).toBe(0);
    // The owner sells it on their own word; the sale will say what it took.
    await ownerOf(shop).post("/sales/digital", digital()).expect(201);
  });
});
