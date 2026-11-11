import {
  newId,
  type SaleRecord2Wire,
  type StocktakeRow,
  type StocktakeView,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Stocktakes (design 7.8, build plan 5.3): a blind count set against the
 * book as it stood at the moment of counting, reviewed and posted by a
 * manager as STOCKTAKE movements, with selling going on meanwhile (S19).
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const at = (shop: { businessId: string }, rest = "") =>
  `/businesses/${shop.businessId}/stock${rest}`;
const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

/** A shop holding 20 pieces bought at GHS 3.00 each; with `tracked`, none yet and batches kept. */
async function countingShop(tracked = false) {
  const shop = await createDemoShop(opsDb);
  if (tracked) {
    const variant = await opsDb.variant.findFirstOrThrow({
      where: { id: shop.variantId },
    });
    await opsDb.product.update({
      data: { tracksBatches: true },
      where: {
        businessId_id: { businessId: shop.businessId, id: variant.productId },
      },
    });
  }
  // The demo shop opens with 20 pieces at no known cost.
  await ownerOf(shop)
    .post(at(shop, "/adjustments"), {
      branchId: shop.branchId,
      id: newId(),
      note: null,
      quantity: "-20000",
      reason: "CORRECTION",
      variantId: shop.variantId,
    })
    .expect(201);
  if (!tracked) await receive(shop, 20);
  await settle(shop);
  return shop;
}

/**
 * Dates what has moved so far two hours back, so the stock was already
 * there when a test counts it "ten minutes ago".
 */
const settle = (shop: DemoShop) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    await tx.$executeRaw`
      UPDATE stock_movement SET occurred_at = occurred_at - interval '2 hours'
      WHERE business_id = ${shop.businessId}::uuid
        AND occurred_at > now() - interval '1 hour'`;
  });

const receive = (
  shop: DemoShop,
  pieces: number,
  batch?: { expiresOn: null | string; number: string },
) =>
  ownerOf(shop)
    .post(at(shop, "/receipts"), {
      branchId: shop.branchId,
      id: newId(),
      lines: [
        {
          ...(batch ? { batch } : {}),
          cost: "300",
          count: String(pieces * 1000),
          id: newId(),
          unitId: shop.variantId,
        },
      ],
      note: null,
      supplier: null,
    })
    .expect(201);

let seq = 0;
/** A cash sale of `pieces`, made at `occurredAt` and sent now. */
async function sell(
  shop: DemoShop,
  pieces: number,
  occurredAt = minutesAgo(0),
) {
  seq++;
  const total = String(4500 * pieces);
  const record: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g",
        unitId: null,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `C3-${String(700_000 + seq)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: total, id: newId(), method: "CASH", reference: null }],
    total,
  };
  const pushed = await ownerOf(shop)
    .post("/sync/push", {
      ops: [
        {
          occurredAt,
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

const flagsOf = async (shop: DemoShop, saleId: string) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: saleId } }),
    )
  ).flags;

/** What the branch holds: in all, and batch by batch under each batch's number. */
const held = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findFirstOrThrow({
      where: { variantId: shop.variantId },
    });
    const batches = await tx.stockBatchPosition.findMany({
      include: { batch: { select: { id: true, number: true } } },
      where: { variantId: shop.variantId },
    });
    return {
      batches: Object.fromEntries(
        batches.map((one) => [one.batch.number, one.onHand]),
      ),
      ids: Object.fromEntries(
        batches.map((one) => [one.batch.number, one.batch.id]),
      ),
      onHand: position.onHand,
    };
  });
const movementsOf = (shop: DemoShop, sourceId: string) =>
  withTenant(shop.businessId, async (tx) =>
    (
      await tx.stockMovement.findMany({
        include: { batch: { select: { number: true } } },
        where: { sourceId },
      })
    )
      .map(
        (one) =>
          `${one.type} ${String(one.quantity)} ${one.batch?.number ?? "-"}`,
      )
      .sort(),
  );

type Api = ReturnType<typeof caller>;
const start = async (shop: DemoShop, as: Api = ownerOf(shop), id = newId()) =>
  (
    await as
      .post(at(shop, "/stocktakes"), { branchId: shop.branchId, id })
      .expect(201)
  ).body as StocktakeView;
const count = (
  shop: DemoShop,
  stocktakeId: string,
  pieces: number,
  change: { as?: Api; batchId?: string | undefined; countedAt?: string } = {},
) =>
  (change.as ?? ownerOf(shop)).put(
    at(shop, `/stocktakes/${stocktakeId}/counts`),
    {
      counts: [
        {
          ...(change.batchId ? { batchId: change.batchId } : {}),
          counted: String(pieces * 1000),
          countedAt: change.countedAt ?? new Date().toISOString(),
          variantId: shop.variantId,
        },
      ],
    },
  );
const step = (
  shop: DemoShop,
  stocktakeId: string,
  what: "post" | "submit",
  as: Api = ownerOf(shop),
) => as.post(at(shop, `/stocktakes/${stocktakeId}/${what}`), {});
const read = async (shop: DemoShop, stocktakeId: string, as = ownerOf(shop)) =>
  (await as.get(at(shop, `/stocktakes/${stocktakeId}`)).expect(200))
    .body as StocktakeView;

/** Someone else at the shop: everywhere, or only at the branches named. */
async function colleague(
  shop: DemoShop,
  role: "CASHIER" | "MANAGER" | "STOCK_KEEPER",
  branchIds?: string[],
) {
  const person = await signedUp(app);
  const id = newId();
  await opsDb.membership.create({
    data: {
      allBranches: branchIds === undefined,
      businessId: shop.businessId,
      id,
      name: role,
      personId: person.personId,
      role,
    },
  });
  if (branchIds)
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.membershipBranch.createMany({
        data: branchIds.map((branchId) => ({
          branchId,
          businessId: shop.businessId,
          membershipId: id,
        })),
      });
    });
  return person;
}

describe("counting stock while the shop trades (S19)", () => {
  it("posts the difference from the book at the moment of the count, and flags a sale that arrives after", async () => {
    const shop = await countingShop();
    const take = await start(shop);
    expect(take).toMatchObject({ status: "COUNTING", whole: true });
    expect(take.number).toMatch(/^C-\d{6}$/);
    // The book says 20, the shelf holds 18.
    await count(shop, take.id, 18).expect(200);
    // One sold since the count.
    await sell(shop, 1);
    await step(shop, take.id, "submit").expect(200);
    const posted = (await step(shop, take.id, "post").expect(200))
      .body as StocktakeView;
    expect(posted.status).toBe("POSTED");
    expect(posted.lines[0]?.figures).toEqual({
      book: "20000",
      value: "-600",
      variance: "-2000",
    });
    expect(posted.summary).toEqual({
      differ: 1,
      down: "600",
      matched: 0,
      up: "0",
    });
    expect(await movementsOf(shop, take.id)).toEqual(["STOCKTAKE -2000 -"]);
    expect((await held(shop)).onHand).toBe(17_000n);
    expect(
      await opsDb.outboxEvent.count({
        where: { aggregateId: take.id, type: "stocktake.posted" },
      }),
    ).toBe(1);

    // A sale made before the count arrives after it was posted: the count
    // already saw it gone, so it applies and is flagged.
    const late = await sell(shop, 1, minutesAgo(25));
    expect((await held(shop)).onHand).toBe(16_000n);
    expect(await flagsOf(shop, late.saleId)).toContain("LATE_AFTER_STOCKTAKE");
    // A sale made after the count is nothing to look at.
    const usual = await sell(shop, 1);
    expect(await flagsOf(shop, usual.saleId)).toEqual([]);
  });

  it("takes in a sale made before the count that arrives before posting, with no flag", async () => {
    const shop = await countingShop();
    const take = await start(shop);
    await count(shop, take.id, 18).expect(200);
    await step(shop, take.id, "submit").expect(200);
    expect((await read(shop, take.id)).lines[0]?.figures?.variance).toBe(
      "-2000",
    );
    // It was sold before the shelf was counted: the book at that moment
    // was 19, so one is missing, not two.
    const early = await sell(shop, 1, minutesAgo(25));
    expect((await read(shop, take.id)).lines[0]?.figures).toMatchObject({
      book: "19000",
      variance: "-1000",
    });
    await step(shop, take.id, "post").expect(200);
    expect((await held(shop)).onHand).toBe(18_000n);
    expect(await movementsOf(shop, take.id)).toEqual(["STOCKTAKE -1000 -"]);
    expect(await flagsOf(shop, early.saleId)).toEqual([]);
  });

  it("adds what was found extra at the cost on record, and leaves a matching count alone", async () => {
    const shop = await countingShop();
    const extra = await start(shop);
    await count(shop, extra.id, 23).expect(200);
    await step(shop, extra.id, "submit").expect(200);
    const posted = (await step(shop, extra.id, "post").expect(200))
      .body as StocktakeView;
    expect(posted.summary).toMatchObject({ differ: 1, down: "0", up: "900" });
    expect((await held(shop)).onHand).toBe(23_000n);
    const same = await start(shop);
    await count(shop, same.id, 23).expect(200);
    await step(shop, same.id, "submit").expect(200);
    await step(shop, same.id, "post").expect(200);
    expect(await movementsOf(shop, same.id)).toEqual([]);
    expect((await read(shop, same.id)).summary).toMatchObject({
      differ: 0,
      matched: 1,
    });
  });
});

describe("an ingredient that does not match the book", () => {
  it("names the made-to-order items whose recipe uses it, to who may post", async () => {
    const shop = await countingShop();
    const made = (
      await ownerOf(shop)
        .post(`/businesses/${shop.businessId}/products`, {
          categoryId: null,
          kind: "RECIPE",
          name: `Milo drink ${newId().slice(-6)}`,
          tracksBatches: false,
          variants: [
            {
              baseUnit: "cup",
              name: null,
              units: [
                { barcode: null, factor: "1000", name: "cup", price: "600" },
              ],
            },
          ],
        })
        .expect(201)
    ).body as { name: string; variants: { id: string }[] };
    const cup = made.variants[0]?.id ?? "";
    await ownerOf(shop)
      .put(`/businesses/${shop.businessId}/recipes/${cup}`, {
        components: [{ quantity: "2000", variantId: shop.variantId }],
      })
      .expect(200);
    const take = await start(shop);
    const differs = (await count(shop, take.id, 18).expect(200))
      .body as StocktakeView;
    expect(differs.lines[0]?.usedIn).toEqual([
      { name: made.name, variantId: cup },
    ]);
    // A count that matches has nothing to explain.
    const matches = (await count(shop, take.id, 20).expect(200))
      .body as StocktakeView;
    expect(matches.lines[0]?.usedIn).toBeUndefined();
  });
});

describe("counting a product that keeps batches", () => {
  it("counts batch by batch and corrects each batch", async () => {
    const shop = await countingShop(true);
    await receive(shop, 10, { expiresOn: "2030-01-31", number: "A" });
    await receive(shop, 10, { expiresOn: "2030-06-30", number: "B" });
    await settle(shop);
    const { ids } = await held(shop);
    const take = await start(shop);
    await count(shop, take.id, 8, { batchId: ids.A }).expect(200);
    await count(shop, take.id, 11, { batchId: ids.B }).expect(200);
    // And none found with no batch, which is what the book says.
    await count(shop, take.id, 0).expect(200);
    await step(shop, take.id, "submit").expect(200);
    await step(shop, take.id, "post").expect(200);
    expect(await movementsOf(shop, take.id)).toEqual([
      "STOCKTAKE -2000 A",
      "STOCKTAKE 1000 B",
    ]);
    expect(await held(shop)).toMatchObject({
      batches: { A: 8000n, B: 11_000n },
      onHand: 19_000n,
    });
  });

  it("takes from no batch what a batch sold down since the count cannot give", async () => {
    const shop = await countingShop(true);
    await receive(shop, 10, { expiresOn: "2030-01-31", number: "A" });
    await settle(shop);
    const { ids } = await held(shop);
    const take = await start(shop);
    // Nothing of A on the shelf; then nine are sold as A.
    await count(shop, take.id, 0, {
      batchId: ids.A,
    }).expect(200);
    await sell(shop, 9);
    await step(shop, take.id, "submit").expect(200);
    await step(shop, take.id, "post").expect(200);
    expect(await movementsOf(shop, take.id)).toEqual([
      "STOCKTAKE -1000 A",
      "STOCKTAKE -9000 -",
    ]);
    expect(await held(shop)).toMatchObject({
      batches: { A: 0n },
      onHand: -9000n,
    });
  });

  it("refuses a batch that is not the item's", async () => {
    const shop = await countingShop(true);
    const take = await start(shop);
    const refused = await count(shop, take.id, 1, { batchId: newId() });
    expect([refused.status, (refused.body as { code: string }).code]).toEqual([
      400,
      "VALIDATION_FAILED",
    ]);
  });
});

describe("a stocktake's steps", () => {
  it("starts once, one at a branch at a time, and keeps the latest look at the shelf", async () => {
    const shop = await countingShop();
    const id = newId();
    const first = await start(shop, ownerOf(shop), id);
    expect((await start(shop, ownerOf(shop), id)).number).toBe(first.number);
    const second = await ownerOf(shop).post(at(shop, "/stocktakes"), {
      branchId: shop.branchId,
      id: newId(),
    });
    expect([second.status, (second.body as { code: string }).code]).toEqual([
      409,
      "CONFLICT",
    ]);
    const unknown = await ownerOf(shop).post(at(shop, "/stocktakes"), {
      branchId: shop.branchId,
      categoryIds: [newId()],
      id: newId(),
    });
    expect(unknown.status).toBe(400);

    // Nothing counted: nothing to review.
    expect((await step(shop, id, "submit")).status).toBe(400);
    const earlier = new Date().toISOString();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const looked = new Date().toISOString();
    await count(shop, id, 18, { countedAt: looked }).expect(200);
    // The same count again, and an older look at the shelf, change nothing.
    await count(shop, id, 18, { countedAt: looked }).expect(200);
    await count(shop, id, 5, { countedAt: earlier }).expect(200);
    expect((await read(shop, id)).lines.map((line) => line.counted)).toEqual([
      "18000",
    ]);
    // A phone whose clock is behind: its count is taken as made when the
    // stocktake began, never before, so it does not replace a later look.
    await count(shop, id, 7, { countedAt: minutesAgo(600) }).expect(200);
    expect((await read(shop, id)).lines.map((line) => line.counted)).toEqual([
      "18000",
    ]);
    // A later look replaces it.
    const recount = (await count(shop, id, 19).expect(200))
      .body as StocktakeView;
    expect(recount.lines.map((line) => line.counted)).toEqual(["19000"]);
    expect(recount.counted).toBe(1);

    // Not posted before it is sent for review.
    expect((await step(shop, id, "post")).status).toBe(409);
    await step(shop, id, "submit").expect(200);
    await step(shop, id, "submit").expect(200);
    await step(shop, id, "post").expect(200);
    // Posted once.
    await step(shop, id, "post").expect(200);
    expect(await movementsOf(shop, id)).toEqual(["STOCKTAKE -1000 -"]);
    expect((await held(shop)).onHand).toBe(19_000n);
    // Its counts are closed, and it cannot be cancelled.
    expect((await count(shop, id, 3)).status).toBe(409);
    expect(
      (
        await ownerOf(shop).post(at(shop, `/stocktakes/${id}/cancel`), {
          reason: "Changed my mind",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await withTenant(shop.businessId, (tx) =>
          tx.auditEvent.findMany({ where: { resourceId: id } }),
        )
      )
        .map((one) => one.action)
        .sort(),
    ).toEqual([
      "stock.stocktake_posted",
      "stock.stocktake_started",
      "stock.stocktake_submitted",
    ]);
    // With that one closed, another can start.
    await start(shop);
  });

  it("cancels without moving anything", async () => {
    const shop = await countingShop();
    const take = await start(shop);
    await count(shop, take.id, 3).expect(200);
    const cancelled = (
      await ownerOf(shop)
        .post(at(shop, `/stocktakes/${take.id}/cancel`), {
          reason: "Counted the wrong shelf",
        })
        .expect(200)
    ).body as StocktakeView;
    expect(cancelled).toMatchObject({
      cancelReason: "Counted the wrong shelf",
      status: "CANCELLED",
    });
    // A cancelled count posted nothing: it shows no differences.
    expect(cancelled.lines[0]?.figures).toBeUndefined();
    expect(await movementsOf(shop, take.id)).toEqual([]);
    expect((await held(shop)).onHand).toBe(20_000n);
    expect((await step(shop, take.id, "post")).status).toBe(409);
    const list = (
      await ownerOf(shop)
        .get(at(shop, `/stocktakes?branchId=${shop.branchId}`))
        .expect(200)
    ).body as { stocktakes: StocktakeRow[] };
    expect(list.stocktakes.map((row) => [row.status, row.counted])).toEqual([
      ["CANCELLED", 1],
    ]);
  });
});

describe("who may count and who may post", () => {
  it("keeps the book from whoever counts, and posting to a manager", async () => {
    const shop = await countingShop();
    const cashier = await colleague(shop, "CASHIER");
    expect(
      (
        await cashier.as.post(at(shop, "/stocktakes"), {
          branchId: shop.branchId,
          id: newId(),
        })
      ).status,
    ).toBe(403);
    const keeper = await colleague(shop, "STOCK_KEEPER", [shop.branchId]);
    const take = await start(shop, keeper.as);
    const counted = (
      await count(shop, take.id, 18, { as: keeper.as }).expect(200)
    ).body as StocktakeView;
    // Counting is blind: no book, no difference, no summary.
    expect(counted.lines[0]).toMatchObject({
      counted: "18000",
      countedBy: "STOCK_KEEPER",
    });
    expect(counted.lines[0]?.figures).toBeUndefined();
    expect(counted.summary).toBeUndefined();
    await step(shop, take.id, "submit", keeper.as).expect(200);
    // In review the keeper can neither change a count, post nor cancel.
    expect((await count(shop, take.id, 20, { as: keeper.as })).status).toBe(
      403,
    );
    expect((await step(shop, take.id, "post", keeper.as)).status).toBe(403);
    expect(
      (
        await keeper.as.post(at(shop, `/stocktakes/${take.id}/cancel`), {
          reason: "Let me start again",
        })
      ).status,
    ).toBe(403);
    // The manager sees the figures, and was not the one who counted.
    const review = await read(shop, take.id);
    expect(review.lines[0]?.figures?.variance).toBe("-2000");
    expect(review.soleCounter).toBe(false);
    // A recount by the manager makes them the only counter, which is said.
    const recount = (await count(shop, take.id, 19).expect(200))
      .body as StocktakeView;
    expect(recount.soleCounter).toBe(true);

    // Someone at another branch sees none of it; nor does another business.
    const other = newId();
    await opsDb.branch.create({
      data: { businessId: shop.businessId, id: other, name: "Kejetia" },
    });
    const elsewhere = await colleague(shop, "MANAGER", [other]);
    expect(
      (await elsewhere.as.get(at(shop, `/stocktakes/${take.id}`))).status,
    ).toBe(404);
    expect((await step(shop, take.id, "post", elsewhere.as)).status).toBe(404);
    expect(
      (
        (await elsewhere.as.get(at(shop, "/stocktakes")).expect(200)).body as {
          stocktakes: StocktakeRow[];
        }
      ).stocktakes,
    ).toEqual([]);
    const stranger = ownerOf(await createDemoShop(opsDb));
    expect(
      (await stranger.get(at(shop, `/stocktakes/${take.id}`))).status,
    ).toBe(404);
    await step(shop, take.id, "post").expect(200);
    expect((await held(shop)).onHand).toBe(19_000n);
  });
});
