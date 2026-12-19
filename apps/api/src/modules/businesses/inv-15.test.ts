import { newId } from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const PAST = new Date(Date.now() - 1000);

type Standing = Parameters<typeof createDemoShop>[1];

/**
 * A business trades from the day it signs up (design 7.2). These may not:
 * each with the code its phones and pages are told.
 */
const STOPPED: [string, NonNullable<Standing>, string][] = [
  [
    "unverified business past its due day",
    { businessStatus: "DRAFT", verificationDueAt: PAST },
    "VERIFICATION_DUE",
  ],
  [
    "rejected business",
    { businessStatus: "REJECTED" },
    "BUSINESS_NOT_APPROVED",
  ],
  ["closed business", { businessStatus: "CLOSED" }, "BUSINESS_NOT_APPROVED"],
  ["suspended business", { businessStatus: "SUSPENDED" }, "BUSINESS_SUSPENDED"],
];

/** And these may, verified or not. */
const TRADING: [string, NonNullable<Standing>][] = [
  ["new business in its days of grace", { businessStatus: "DRAFT" }],
  [
    "business whose details are sent, past the due day",
    { businessStatus: "SUBMITTED", verificationDueAt: PAST },
  ],
  [
    "business in review",
    { businessStatus: "IN_REVIEW", verificationDueAt: PAST },
  ],
  [
    "business asked for more",
    { businessStatus: "NEEDS_INFO", verificationDueAt: PAST },
  ],
  [
    "verified business",
    { businessStatus: "APPROVED", verificationDueAt: PAST },
  ],
];

let counter = 0;
const lines = (shop: DemoShop) => [
  {
    id: newId(),
    lineTotal: "4500",
    name: "Milo 400g",
    quantity: "1000",
    unitPrice: "4500",
    variantId: shop.variantId,
  },
];
const number = () => `K7-${String(++counter).padStart(6, "0")}`;

const digitalSale = (shop: DemoShop) => ({
  lines: lines(shop),
  number: number(),
  saleId: newId(),
  tenders: [{ amount: "4500", id: newId(), method: "QR" }],
  total: "4500",
});

const cashOp = (shop: DemoShop) => ({
  occurredAt: new Date().toISOString(),
  opId: newId(),
  payload: {
    lines: lines(shop),
    number: number(),
    saleId: newId(),
    tenders: [{ amount: "4500", id: newId(), method: "CASH" }],
    total: "4500",
  },
  schemaVersion: 1,
  seq: counter,
  type: "sale.record",
});

const asPhone = (shop: DemoShop, path: string) =>
  request(app)
    .post(`/v1${path}`)
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0");

const sales = (shop: DemoShop) =>
  withTenant(shop.businessId, (tx) => tx.sale.count());

describe("INV-15: a business that may not trade makes no sale and takes no payment", () => {
  it.each(STOPPED)(
    "makes no sale of a %s's cash sale through sync",
    async (_what, standing, code) => {
      const shop = await createDemoShop(opsDb, standing);
      const answer = await asPhone(shop, "/sync/push").send({
        ops: [cashOp(shop)],
      });

      // A suspended business sold before it was suspended, perhaps: what
      // its phones send is kept for a person, and no sale is made of it
      // (design 7.10). Any other standing is refused at the door, and the
      // phone keeps what it holds.
      if (code === "BUSINESS_SUSPENDED") {
        expect(answer.status).toBe(200);
        expect(answer.body).toMatchObject({
          results: [{ code, status: "HELD" }],
        });
      } else {
        expect(answer.status).toBe(403);
        expect((answer.body as { code: string }).code).toBe(code);
      }
      expect(await sales(shop)).toBe(0);
    },
  );

  it.each(STOPPED)(
    "refuses a %s's digital sale through the API",
    async (_what, standing, code) => {
      const shop = await createDemoShop(opsDb, standing);

      const refused = await asPhone(shop, "/sales/digital")
        .send(digitalSale(shop))
        .expect(403);

      expect((refused.body as { code: string }).code).toBe(code);
      expect(await sales(shop)).toBe(0);
    },
  );

  it.each(TRADING)(
    "lets a %s sell for cash and by mobile money",
    async (_what, standing) => {
      const shop = await createDemoShop(opsDb, standing);

      const pushed = await asPhone(shop, "/sync/push")
        .send({ ops: [cashOp(shop)] })
        .expect(200);
      await asPhone(shop, "/sales/digital").send(digitalSale(shop)).expect(201);

      expect(pushed.body).toMatchObject({ results: [{ status: "APPLIED" }] });
      expect(await sales(shop)).toBe(2);
    },
  );

  it("starts no payment for a sale whose business was suspended after it was made", async () => {
    const shop = await createDemoShop(opsDb);
    const created = await asPhone(shop, "/sales/digital")
      .send(digitalSale(shop))
      .expect(201);
    const { payToken } = created.body as { payToken: string };
    await opsDb.business.update({
      data: { status: "SUSPENDED" },
      where: { id: shop.businessId },
    });

    const refused = await request(app)
      .post(`/v1/pay/${payToken}/attempts`)
      .send({ msisdn: "0241234567", network: "MTN" })
      .expect(409);

    expect((refused.body as { code: string }).code).toBe("SALE_NOT_PAYABLE");
    expect(
      await withTenant(shop.businessId, (tx) => tx.paymentAttempt.count()),
    ).toBe(0);
  });
});
