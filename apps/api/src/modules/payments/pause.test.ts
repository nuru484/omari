import {
  type DigitalSaleRecordWire,
  newId,
  type PayView,
  type PullPage,
  type ShopPayView,
} from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { caller } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { settleCharge } from "./infra/memory-provider";

// The switch is one setting for all of Omari, and the test database is
// shared: it is thrown here for this file alone, never written.
const paused = vi.hoisted(() => ({ now: false }));
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key === "pay.provider_paused"
        ? Promise.resolve(paused.now ? 1 : 0)
        : actual.setting(key),
  };
});

/*
 * The provider-outage switch (design 7.11, Phase 4's exit criteria): when
 * an operator pauses mobile money, nothing new starts anywhere, what was
 * already started runs to its end, and cash and credit keep working.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

afterEach(() => {
  paused.now = false;
});
afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const codeOf = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
// Ending 67: the memory provider scripts some endings, never this one.
const payer = () => `024${String(randomInt(100_000)).padStart(5, "0")}67`;

let counter = 0;
const digital = (shop: DemoShop): DigitalSaleRecordWire => {
  counter++;
  return {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "2000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "9000",
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `P7-${String(600_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: "9000", id: newId(), method: "QR", reference: null }],
    total: "9000",
  };
};
const reservedOf = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findFirstOrThrow({
      where: { variantId: shop.variantId },
    });
    return position.reserved;
  });
const attemptsOf = (shop: DemoShop) =>
  withTenant(shop.businessId, (tx) => tx.paymentAttempt.findMany());

describe("while mobile money is paused", () => {
  it("makes no digital sale and holds no stock, at the counter", async () => {
    const shop = await createDemoShop(opsDb);
    paused.now = true;
    const refused = await ownerOf(shop).post("/sales/digital", digital(shop));
    expect([refused.status, codeOf(refused)]).toEqual([
      503,
      "PROVIDER_UNAVAILABLE",
    ]);
    expect(await reservedOf(shop)).toBe(0n);
    expect(await withTenant(shop.businessId, (tx) => tx.sale.count())).toBe(0);
    // Thrown back, the counter takes mobile money again.
    paused.now = false;
    await ownerOf(shop).post("/sales/digital", digital(shop)).expect(201);
  });

  it("starts no payment on a sale, a shop's QR or a repayment link, and says so on each page", async () => {
    const shop = await createDemoShop(opsDb);
    const made = await ownerOf(shop)
      .post("/sales/digital", digital(shop))
      .expect(201);
    const { payToken } = made.body as { payToken: string };
    const code = await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/branches/${shop.branchId}/pay-code`)
      .expect(200);
    const shopToken = (code.body as { path: string }).path.slice(
      "/shop/".length,
    );
    const view = async () =>
      (await request(app).get(`/v1/pay/${payToken}`).expect(200))
        .body as PayView;
    const shopView = async () =>
      (await request(app).get(`/v1/shop/${shopToken}`).expect(200))
        .body as ShopPayView;
    expect((await view()).paused).toBe(false);
    expect((await shopView()).paused).toBe(false);

    paused.now = true;
    expect(await view()).toMatchObject({ paused: true, state: "PAYABLE" });
    expect((await shopView()).paused).toBe(true);
    const onSale = await request(app)
      .post(`/v1/pay/${payToken}/attempts`)
      .send({ msisdn: payer(), network: "MTN" });
    expect([onSale.status, codeOf(onSale)]).toEqual([
      503,
      "PROVIDER_UNAVAILABLE",
    ]);
    const atShop = await request(app)
      .post(`/v1/shop/${shopToken}/payments`)
      .send({ amount: "2500", msisdn: payer(), network: "MTN" });
    expect([atShop.status, codeOf(atShop)]).toEqual([
      503,
      "PROVIDER_UNAVAILABLE",
    ]);
    // No prompt went out, and no sale was made for one that could not.
    expect(await attemptsOf(shop)).toEqual([]);
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.sale.count({ where: { source: "CUSTOMER_INITIATED" } }),
      ),
    ).toBe(0);
  });

  it("lets a payment already started run to its end", async () => {
    const shop = await createDemoShop(opsDb);
    const record = digital(shop);
    const made = await ownerOf(shop).post("/sales/digital", record).expect(201);
    const { payToken } = made.body as { payToken: string };
    await request(app)
      .post(`/v1/pay/${payToken}/attempts`)
      .send({ msisdn: payer(), network: "MTN" })
      .expect(202);
    const [attempt] = await attemptsOf(shop);

    paused.now = true;
    const event = settleCharge(
      SECRET,
      attempt?.requestReference ?? "",
      "succeeded",
    );
    await request(app)
      .post("/v1/webhooks/memory")
      .set("Content-Type", "application/json")
      .set("X-Omari-Signature", event.signature)
      .send(event.body)
      .expect(200);
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: record.saleId } }),
    );
    expect(sale.status).toBe("COMPLETED");
    expect(
      ((await request(app).get(`/v1/pay/${payToken}`)).body as PayView).state,
    ).toBe("PAID");
  });

  it("leaves cash working, and tells the counter at its next sync", async () => {
    const shop = await createDemoShop(opsDb);
    paused.now = true;
    const op = {
      occurredAt: new Date().toISOString(),
      opId: newId(),
      payload: {
        lines: [
          {
            id: newId(),
            lineTotal: "9000",
            name: "Milo 400g",
            quantity: "2000",
            unitPrice: "4500",
            variantId: shop.variantId,
          },
        ],
        number: `P7-${String(700_000 + ++counter)}`,
        saleId: newId(),
        tenders: [{ amount: "9000", id: newId(), method: "CASH" }],
        total: "9000",
      },
      schemaVersion: 1,
      seq: 1,
      type: "sale.record",
    };
    const pushed = await ownerOf(shop)
      .post("/sync/push", { ops: [op] })
      .expect(200);
    expect(pushed.body).toEqual({
      results: [{ opId: op.opId, status: "APPLIED" }],
    });
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: op.payload.saleId } }),
    );
    expect(sale.status).toBe("COMPLETED");

    const pull = async () =>
      ((await ownerOf(shop).get("/sync/pull").expect(200)).body as PullPage)
        .settings.providerPaused;
    expect(await pull()).toBe(true);
    paused.now = false;
    expect(await pull()).toBe(false);
  });
});
