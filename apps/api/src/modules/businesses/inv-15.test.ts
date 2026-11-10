import { BUSINESS_STATUSES, type BusinessStatus, newId } from "@omari/core";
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

const NOT_APPROVED = BUSINESS_STATUSES.filter(
  (status) => status !== "APPROVED",
);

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

const codeFor = (status: BusinessStatus) =>
  status === "SUSPENDED" ? "BUSINESS_SUSPENDED" : "BUSINESS_NOT_APPROVED";

describe("INV-15: a business that is not approved makes no sale and takes no payment", () => {
  it.each(NOT_APPROVED)(
    "makes no sale of a %s business's cash sale through sync",
    async (businessStatus) => {
      const shop = await createDemoShop(opsDb, { businessStatus });
      const answer = await asPhone(shop, "/sync/push").send({
        ops: [cashOp(shop)],
      });

      // A suspended business sold before it was suspended, perhaps: what
      // its phones send is kept for a person, and no sale is made of it
      // (design 7.10). Any other standing is refused at the door.
      if (businessStatus === "SUSPENDED") {
        expect(answer.status).toBe(200);
        expect(answer.body).toMatchObject({
          results: [{ code: "BUSINESS_SUSPENDED", status: "HELD" }],
        });
      } else {
        expect(answer.status).toBe(403);
        expect((answer.body as { code: string }).code).toBe(
          codeFor(businessStatus),
        );
      }
      expect(await sales(shop)).toBe(0);
    },
  );

  it.each(NOT_APPROVED)(
    "refuses a %s business's digital sale through the API",
    async (businessStatus) => {
      const shop = await createDemoShop(opsDb, { businessStatus });

      const refused = await asPhone(shop, "/sales/digital")
        .send(digitalSale(shop))
        .expect(403);

      expect((refused.body as { code: string }).code).toBe(
        codeFor(businessStatus),
      );
      expect(await sales(shop)).toBe(0);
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
