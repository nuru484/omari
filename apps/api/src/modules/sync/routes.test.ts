import {
  newId,
  type SaleRecordWire,
  type SyncOpResult,
  type SyncOpWire,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

// Exercises apply-ops and record-sale through the HTTP boundary.
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => opsDb.$disconnect());

let counter = 0;
function saleOp(
  shop: DemoShop,
  change: Partial<SaleRecordWire> = {},
  quantity = "2000",
): SyncOpWire & { payload: SaleRecordWire } {
  counter++;
  const lineTotal = String((4500n * BigInt(quantity)) / 1000n);
  return {
    opId: newId(),
    seq: counter,
    type: "sale.record",
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    payload: {
      saleId: newId(),
      number: `K7-${String(counter).padStart(6, "0")}`,
      lines: [
        {
          id: newId(),
          variantId: shop.variantId,
          name: "Milo 400g",
          quantity,
          unitPrice: "4500",
          lineTotal,
        },
      ],
      tenders: [{ id: newId(), method: "CASH", amount: lineTotal }],
      total: lineTotal,
      ...change,
    },
  };
}

const push = (shop: DemoShop, ops: unknown[]) =>
  request(app)
    .post("/v1/sync/push")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .send({ ops });

const onHand = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findUniqueOrThrow({
      where: {
        businessId_branchId_variantId: {
          branchId: shop.branchId,
          businessId: shop.businessId,
          variantId: shop.variantId,
        },
      },
    });
    return position.onHand;
  });

describe("POST /v1/sync/push", () => {
  it("records a cash sale: the sale, its line, its tender, a movement, the position, an audit entry and an event", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    const res = await push(shop, [op]).expect(200);
    expect(res.body).toEqual({
      results: [{ opId: op.opId, status: "APPLIED" }],
    });

    const saleId = op.payload.saleId;
    await withTenant(shop.businessId, async (tx) => {
      const sale = await tx.sale.findFirstOrThrow({
        include: { lines: true, tenders: true },
        where: { id: saleId },
      });
      expect(sale).toMatchObject({
        branchId: shop.branchId,
        deviceId: shop.deviceId,
        kind: "BASKET",
        number: op.payload.number,
        status: "COMPLETED",
        total: 9000n,
      });
      expect(sale.completedAt).not.toBeNull();
      expect(sale.lines).toHaveLength(1);
      expect(sale.tenders[0]).toMatchObject({
        amount: 9000n,
        evidenceClass: "MERCHANT_REPORTED",
        method: "CASH",
        status: "CONFIRMED",
      });
      const movements = await tx.stockMovement.findMany({
        where: { sourceId: saleId },
      });
      expect(movements).toHaveLength(1);
      expect(movements[0]).toMatchObject({ quantity: -2000n, type: "SALE" });
      const audit = await tx.auditEvent.findMany({
        where: { resourceId: saleId },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: "sale.recorded",
        deviceId: shop.deviceId,
      });
    });
    expect(await onHand(shop)).toBe(18_000n);
    const events = await opsDb.outboxEvent.findMany({
      where: { aggregateId: saleId },
    });
    expect(events.map((event) => event.type)).toEqual(["sale.completed"]);
  });

  it("answers a retried operation DUPLICATE and deducts stock once", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    const again = await push(shop, [op]).expect(200);
    expect(again.body.results).toEqual([
      { opId: op.opId, status: "DUPLICATE" },
    ]);
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("deducts once when the same operation arrives twice at the same moment", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    const answers = await Promise.all([push(shop, [op]), push(shop, [op])]);
    const statuses = answers
      .map((res) => (res.body.results as SyncOpResult[])[0]?.status)
      .sort();
    expect(statuses).toEqual(["APPLIED", "DUPLICATE"]);
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("treats the same sale under a new operation id as the same sale", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    const res = await push(shop, [{ ...op, opId: newId() }]).expect(200);
    expect(res.body.results[0].status).toBe("DUPLICATE");
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("rejects a sale whose numbers do not agree, records nothing, and gives the same answer on retry", async () => {
    const shop = await createDemoShop(opsDb);
    const op = saleOp(shop, { total: "8000" });
    for (const _attempt of [1, 2]) {
      const res = await push(shop, [op]).expect(200);
      expect(res.body.results).toEqual([
        { code: "AMOUNT_MISMATCH", opId: op.opId, status: "REJECTED" },
      ]);
    }
    expect(await onHand(shop)).toBe(20_000n);
    await withTenant(shop.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
    });
  });

  it("rejects one malformed operation without losing the others in the batch", async () => {
    const shop = await createDemoShop(opsDb);
    const good = saleOp(shop);
    const bad = { ...saleOp(shop), payload: { nonsense: true } };
    const unknown = { ...saleOp(shop), type: "sale.teleport" };
    const res = await push(shop, [bad, good, unknown]).expect(200);
    const results: SyncOpResult[] = res.body.results;
    const answer = (opId: string) => results.find((r) => r.opId === opId);
    expect(answer(good.opId)).toEqual({ opId: good.opId, status: "APPLIED" });
    expect(answer(bad.opId)).toMatchObject({
      code: "VALIDATION_FAILED",
      status: "REJECTED",
    });
    expect(answer(unknown.opId)).toMatchObject({
      code: "VALIDATION_FAILED",
      status: "REJECTED",
    });
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("applies a batch in the device's order, whatever order it arrives in", async () => {
    const shop = await createDemoShop(opsDb);
    const first = saleOp(shop);
    const second = saleOp(shop);
    const res = await push(shop, [second, first]).expect(200);
    const order = (res.body.results as SyncOpResult[]).map((r) => r.opId);
    expect(order).toEqual([first.opId, second.opId]);
  });

  it("lets a sale go through with too little stock, and flags it", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 1000n });
    const op = saleOp(shop);
    await push(shop, [op]).expect(200);
    expect(await onHand(shop)).toBe(-1000n);
    await withTenant(shop.businessId, async (tx) => {
      const sale = await tx.sale.findFirstOrThrow();
      expect(sale.flags).toContain("NEGATIVE_STOCK");
    });
  });

  it("rejects a sale of another business's product and touches neither shop", async () => {
    const [mine, theirs] = await Promise.all([
      createDemoShop(opsDb),
      createDemoShop(opsDb),
    ]);
    const op = saleOp(theirs);
    const res = await push(mine, [op]).expect(200);
    expect(res.body.results[0]).toMatchObject({
      code: "NOT_FOUND",
      status: "REJECTED",
    });
    expect(await onHand(theirs)).toBe(20_000n);
    await withTenant(theirs.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
    });
  });

  it("rejects a second sale that reuses a sale number", async () => {
    const shop = await createDemoShop(opsDb);
    const first = saleOp(shop);
    const clash = saleOp(shop, { number: first.payload.number });
    const res = await push(shop, [first, clash]).expect(200);
    expect(res.body.results[1]).toMatchObject({
      code: "CONFLICT",
      status: "REJECTED",
    });
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("refuses a request with no token, an unknown token, or a revoked phone", async () => {
    const shop = await createDemoShop(opsDb);
    const body = { ops: [saleOp(shop)] };
    const none = await request(app)
      .post("/v1/sync/push")
      .send(body)
      .expect(401);
    expect(none.body.code).toBe("UNAUTHENTICATED");
    await request(app)
      .post("/v1/sync/push")
      .set("Authorization", "Bearer not-a-real-token")
      .send(body)
      .expect(401);
    const revoked = await createDemoShop(opsDb, { deviceStatus: "REVOKED" });
    const res = await push(revoked, [saleOp(revoked)]).expect(403);
    expect(res.body.code).toBe("DEVICE_REVOKED");
    const pending = await createDemoShop(opsDb, { deviceStatus: "PENDING" });
    await push(pending, [saleOp(pending)]).expect(403);
  });

  it("refuses a business that is not approved (INV-15)", async () => {
    const draft = await createDemoShop(opsDb, { businessStatus: "IN_REVIEW" });
    const res = await push(draft, [saleOp(draft)]).expect(403);
    expect(res.body.code).toBe("BUSINESS_NOT_APPROVED");
    const suspended = await createDemoShop(opsDb, {
      businessStatus: "SUSPENDED",
    });
    const held = await push(suspended, [saleOp(suspended)]).expect(403);
    expect(held.body.code).toBe("BUSINESS_SUSPENDED");
    expect(await onHand(draft)).toBe(20_000n);
  });

  it("refuses a body that is not a batch", async () => {
    const shop = await createDemoShop(opsDb);
    const res = await push(shop, []).expect(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });
});

describe("GET /v1/sync/pull", () => {
  const pull = (shop: DemoShop, query = "") =>
    request(app)
      .get(`/v1/sync/pull${query}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`);

  it("gives the phone its shop, its sale-number prefix and what it sells, with money as strings", async () => {
    const shop = await createDemoShop(opsDb, { name: "Kofi's Cold Store" });
    const res = await pull(shop).expect(200);
    expect(res.body).toEqual({
      business: { name: "Kofi's Cold Store" },
      branch: { name: "Main shop" },
      device: { code: "K7" },
      variants: [
        {
          id: shop.variantId,
          name: "Milo 400g",
          onHand: "20000",
          price: "4500",
        },
      ],
      next: null,
    });
  });

  it("never shows another business's products", async () => {
    const [mine] = await Promise.all([
      createDemoShop(opsDb),
      createDemoShop(opsDb, { product: "Someone else's rice" }),
    ]);
    const res = await pull(mine).expect(200);
    expect(res.body.variants).toHaveLength(1);
    expect(res.body.variants[0].name).toBe("Milo 400g");
  });

  it("needs a device", async () => {
    await request(app).get("/v1/sync/pull").expect(401);
  });

  it("refuses unknown query keys", async () => {
    const shop = await createDemoShop(opsDb);
    await pull(shop, "?limit=1000000").expect(400);
  });
});
