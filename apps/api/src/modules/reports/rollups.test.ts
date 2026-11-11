import {
  Cost,
  newId,
  Quantity,
  type SaleRecord2Wire,
  type SyncOpResult,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  checkRollups,
  dirtyFromEvent,
  NOBODY,
  recomputeRollups,
  ROLLUP_EVENTS,
} from "./rollups";

/*
 * Rollups (design 5.5, build plan 7.3): a branch's day worked out from
 * its sales, returns and expenses whenever something marks it, so the
 * figures equal the source however late a sale arrives.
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

const DAY_MS = 86_400_000;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const today = () => dayOf(new Date());

const asOwner = (shop: DemoShop) => {
  const call = (method: "get" | "post", path: string) =>
    request(app)
      [method](`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`);
  return {
    get: (path: string) => call("get", path),
    post: (path: string, body: object) => call("post", path).send(body),
  };
};

let counter = 0;
let seq = 0;
/** So many Milo at GHS 45.00 sold at the counter, pushed as the phone does. */
async function sell(
  shop: DemoShop,
  pieces: number,
  change: Partial<SaleRecord2Wire> = {},
  occurredAt = new Date(),
  discount = 0,
) {
  const lineTotal = pieces * 4500 - discount;
  const record = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: String(discount),
        factor: "1000",
        id: newId(),
        lineTotal: String(lineTotal),
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(600_000 + ++counter)}`,
    overrideId: null,
    saleId: newId(),
    tenders: [
      {
        amount: String(lineTotal),
        id: newId(),
        method: "CASH",
        reference: null,
      },
    ],
    total: String(lineTotal),
    ...change,
  };
  const [result] = (
    (
      await request(app)
        .post("/v1/sync/push")
        .set("Authorization", `Bearer ${shop.deviceToken}`)
        .send({
          ops: [
            {
              occurredAt: occurredAt.toISOString(),
              opId: newId(),
              payload: record,
              schemaVersion: 2,
              seq: ++seq,
              type: "sale.record",
            },
          ],
        })
        .expect(200)
    ).body as { results: SyncOpResult[] }
  ).results;
  expect(result).toMatchObject({ status: "APPLIED" });
  return record;
}

/**
 * Delivers the business's events as the outbox relay would, each to the
 * consumer that marks days, each once, then works the marked days out.
 * Returns how many days were worked out.
 */
const delivered = new Set<string>();
async function settle(shop: DemoShop): Promise<number> {
  const events = await opsDb.outboxEvent.findMany({
    orderBy: { id: "asc" },
    where: {
      businessId: shop.businessId,
      id: { notIn: [...delivered] },
      type: { in: [...ROLLUP_EVENTS] },
    },
  });
  for (const event of events) {
    delivered.add(event.id);
    await dirtyFromEvent({
      aggregateId: event.aggregateId,
      businessId: event.businessId,
      payload: event.payload,
      type: event.type,
    });
  }
  return (await recomputeRollups(50, shop)).days;
}

const rollupsOf = async (shop: DemoShop, day: string) => {
  const where = { businessDate: new Date(day), businessId: shop.businessId };
  const omit = {
    branchId: true,
    businessDate: true,
    businessId: true,
  } as const;
  return {
    branch: await opsDb.dailyBranchRollup.findFirst({
      omit: { ...omit, computedAt: true },
      where,
    }),
    products: await opsDb.dailyProductRollup.findMany({ omit, where }),
    staff: await opsDb.dailyStaffRollup.findMany({ omit, where }),
    tenders: await opsDb.dailyTenderRollup.findMany({
      omit,
      orderBy: [{ method: "asc" }, { evidenceClass: "asc" }],
      where,
    }),
  };
};

describe("a day's rollups", () => {
  it("equal what the day's sales, returns and expenses come to, worked out by hand", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    const customerId = newId();
    await asOwner(shop)
      .post("/customers", { id: customerId, name: "Ama", phone: newPhone() })
      .expect(201);

    // Two Milo for cash: GHS 90.00.
    const first = await sell(shop, 2);
    // Three with GHS 5.00 off: GHS 130.00, 30.00 in cash and 100.00 on credit.
    await sell(
      shop,
      3,
      {
        customerId,
        tenders: [
          { amount: "3000", id: newId(), method: "CASH", reference: null },
          { amount: "10000", id: newId(), method: "CREDIT", reference: null },
        ],
      },
      new Date(),
      500,
    );
    // GHS 25.00 with no products named.
    await sell(shop, 0, {
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "Paid at the door",
      tenders: [
        { amount: "2500", id: newId(), method: "CASH", reference: null },
      ],
      total: "2500",
    });
    // One of the first two comes back for GHS 45.00 in cash.
    const firstLine = first.lines[0]?.id ?? "";
    await asOwner(shop)
      .post(`/sales/${first.saleId}/returns`, {
        id: newId(),
        lines: [
          {
            count: "1000",
            id: newId(),
            ingredientsBack: false,
            restock: true,
            saleLineId: firstLine,
          },
        ],
        note: null,
        overrideId: null,
        reason: "CHANGED_MIND",
        refunds: [{ amount: "4500", id: newId(), method: "CASH" }],
      })
      .expect(201);
    // GHS 20.00 spent today, and one expense recorded and then deleted.
    const [category] = (
      (await asOwner(shop).get("/expense-categories").expect(200)).body as {
        categories: { id: string }[];
      }
    ).categories;
    const expense = (amount: string) => ({
      amount,
      branchId: shop.branchId,
      categoryId: category?.id ?? "",
      id: newId(),
      note: null,
      spentOn: today(),
    });
    await asOwner(shop).post("/expenses", expense("2000")).expect(201);
    const mistake = expense("99900");
    await asOwner(shop).post("/expenses", mistake).expect(201);
    await asOwner(shop)
      .post(`/expenses/${mistake.id}/delete`, { reason: "Entered twice" })
      .expect(200);

    expect(await settle(shop)).toBe(1);

    // What the goods cost, from the lines themselves: cost a base unit
    // times what left, to the pesewa a line.
    const lines = await withTenant(shop.businessId, (tx) =>
      tx.saleLine.findMany({ where: { businessId: shop.businessId } }),
    );
    const cost = lines.reduce(
      (sum, line) =>
        sum +
        (line.costSnapshot === null
          ? 0n
          : Cost.value(Cost.of(line.costSnapshot), Quantity.of(line.quantity))),
      0n,
    );
    const costed = lines
      .filter((line) => line.costSnapshot !== null)
      .reduce((sum, line) => sum + line.lineTotal, 0n);

    const kept = await rollupsOf(shop, today());
    expect(kept.branch).toEqual({
      cost,
      costed,
      credit: 10_000n,
      detailed: 22_000n,
      discount: 500n,
      expenseCount: 1,
      expenses: 2000n,
      flagged: 0,
      reported: 14_500n,
      returned: 4500n,
      returnedTax: 0n,
      returns: 1,
      sales: 3,
      tax: 0n,
      total: 24_500n,
      verified: 0n,
    });
    expect(kept.products).toEqual([
      {
        cost,
        costed,
        discount: 500n,
        quantity: 5000n,
        returnedAmount: 4500n,
        returnedQuantity: 1000n,
        revenue: 22_000n,
        variantId: shop.variantId,
      },
    ]);
    expect(kept.staff).toEqual([
      {
        discount: 500n,
        membershipId: shop.membershipId,
        returned: 4500n,
        returns: 1,
        sales: 3,
        total: 24_500n,
      },
    ]);
    expect(kept.tenders).toEqual([
      {
        amount: 14_500n,
        count: 3,
        evidenceClass: "MERCHANT_REPORTED",
        method: "CASH",
      },
      {
        amount: 10_000n,
        count: 1,
        evidenceClass: "MERCHANT_REPORTED",
        method: "CREDIT",
      },
    ]);

    // Worked out again with nothing new, it is the same: and the nightly
    // comparison finds nothing to say.
    await settle(shop);
    expect(await rollupsOf(shop, today())).toEqual(kept);
    expect(await checkRollups(10, shop)).toEqual({ checked: 1, different: 0 });
  });

  it("change the right past day when a sale made offline arrives late", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    await sell(shop, 1);
    await settle(shop);
    const before = await rollupsOf(shop, today());
    expect(before.branch).toMatchObject({ sales: 1, total: 4500n });

    // A phone that was offline sends a sale it made two days ago.
    const then = new Date(Date.now() - 2 * DAY_MS);
    await sell(shop, 4, {}, then);
    expect(await settle(shop)).toBe(1);
    expect((await rollupsOf(shop, dayOf(then))).branch).toMatchObject({
      sales: 1,
      total: 18_000n,
    });
    // Today is as it was.
    expect(await rollupsOf(shop, today())).toEqual(before);
  });

  it("keep a sale nobody at the counter made under no member, and a day with nothing on it has no rows", async () => {
    const shop = await createDemoShop(opsDb);
    const saleId = newId();
    // A sale a customer started at the shop's code, paid and completed.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.sale.create({
        data: {
          branchId: shop.branchId,
          businessDate: new Date(today()),
          businessId: shop.businessId,
          completedAt: new Date(),
          id: saleId,
          kind: "AMOUNT_ONLY",
          number: `Q-${String(100_000 + Math.floor(Math.random() * 899_999))}`,
          occurredAt: new Date(),
          source: "CUSTOMER_INITIATED",
          status: "COMPLETED",
          total: 6000n,
        },
      });
      await tx.saleTender.create({
        data: {
          amount: 6000n,
          businessId: shop.businessId,
          evidenceClass: "PROVIDER_VERIFIED",
          id: newId(),
          method: "QR",
          saleId,
          status: "CONFIRMED",
        },
      });
    });
    const key = {
      aggregateId: saleId,
      businessId: shop.businessId,
      payload: {},
      type: "sale.completed",
    };
    expect(await dirtyFromEvent(key)).toEqual({
      branchId: shop.branchId,
      businessId: shop.businessId,
      day: today(),
    });
    // Delivered twice it is one mark, and an event about nothing marks nothing.
    await dirtyFromEvent(key);
    expect(await dirtyFromEvent({ ...key, aggregateId: newId() })).toBeNull();
    expect(await dirtyFromEvent({ ...key, businessId: null })).toBeNull();
    expect((await recomputeRollups(50, shop)).days).toBe(1);

    const kept = await rollupsOf(shop, today());
    expect(kept.branch).toMatchObject({
      detailed: 0n,
      reported: 0n,
      sales: 1,
      total: 6000n,
      verified: 6000n,
    });
    expect(kept.staff).toEqual([
      {
        discount: 0n,
        membershipId: NOBODY,
        returned: 0n,
        returns: 0,
        sales: 1,
        total: 6000n,
      },
    ]);
    expect(kept.tenders).toEqual([
      {
        amount: 6000n,
        count: 1,
        evidenceClass: "PROVIDER_VERIFIED",
        method: "QR",
      },
    ]);

    // A day marked with nothing on it keeps no rows.
    const empty = dayOf(new Date(Date.now() - 20 * DAY_MS));
    await dirtyFromEvent({
      aggregateId: newId(),
      businessId: shop.businessId,
      payload: { branchId: shop.branchId, day: empty },
      type: "expense.deleted",
    });
    expect((await recomputeRollups(50, shop)).days).toBe(1);
    expect((await rollupsOf(shop, empty)).branch).toBeNull();
  });

  it("are compared with their source, and one that differs is said and worked out again", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 100_000n });
    await sell(shop, 2);
    await settle(shop);
    // Someone, or a fault, changes a figure.
    await opsDb.dailyBranchRollup.updateMany({
      data: { total: 1n },
      where: { businessId: shop.businessId },
    });
    expect(await checkRollups(10, shop)).toEqual({ checked: 1, different: 1 });
    // It was marked, not quietly corrected; the job then puts it right.
    expect((await rollupsOf(shop, today())).branch?.total).toBe(1n);
    expect((await recomputeRollups(50, shop)).days).toBe(1);
    expect((await rollupsOf(shop, today())).branch?.total).toBe(9000n);
    expect(await checkRollups(10, shop)).toEqual({ checked: 1, different: 0 });
  });
});
