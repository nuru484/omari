import {
  newId,
  type SaleReceiptView,
  type SaleRecord2Wire,
  type SaleView,
  type SyncOpResult,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { newPhone } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { addCredits } from "../messaging";

/*
 * Receipts by SMS (design 7.19, build plan 6.6): a sale to a customer
 * with a number texts them the receipt's link when the business has
 * receipts on, for a credit; with none left the sale stands and says the
 * receipt was not texted.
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

const asOwner = (shop: DemoShop) => ({
  get: (path: string) =>
    request(app)
      .get(`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`),
  post: (path: string, body: object) =>
    request(app)
      .post(`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .send(body),
  put: (path: string, body: object) =>
    request(app)
      .put(`/v1/businesses/${shop.businessId}${path}`)
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .send(body),
});

/** A shop that texts receipts, with so many credits. */
async function shopTexting(credits: number, footer: null | string = null) {
  const shop = await createDemoShop(opsDb, { onHand: 100_000n });
  await asOwner(shop)
    .put("/receipt-settings", { footer, sms: true })
    .expect(200);
  if (credits > 0)
    await withTenant(shop.businessId, (tx) =>
      addCredits(tx, "GRANT", {
        businessId: shop.businessId,
        credits: BigInt(credits),
      }),
    );
  return shop;
}

async function customer(shop: DemoShop) {
  const phone = newPhone();
  const id = newId();
  await asOwner(shop)
    .post("/customers", { id, name: "Abena Mensah", phone })
    .expect(201);
  return { id, phone };
}

let counter = 0;
const cashSale = (
  shop: DemoShop,
  customerId: null | string,
): SaleRecord2Wire => ({
  customerId,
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
  number: `K7-${String(700_000 + ++counter)}`,
  overrideId: null,
  saleId: newId(),
  tenders: [{ amount: "9000", id: newId(), method: "CASH", reference: null }],
  total: "9000",
});

let seq = 0;
const push = async (shop: DemoShop, record: SaleRecord2Wire, opId = newId()) =>
  (
    (
      await request(app)
        .post("/v1/sync/push")
        .set("Authorization", `Bearer ${shop.deviceToken}`)
        .send({
          ops: [
            {
              occurredAt: new Date().toISOString(),
              opId,
              payload: record,
              schemaVersion: 2,
              seq: ++seq,
              type: "sale.record",
            },
          ],
        })
        .expect(200)
    ).body as { results: SyncOpResult[] }
  ).results[0];

const texts = (shop: DemoShop) =>
  withTenant(shop.businessId, (tx) =>
    tx.smsMessage.findMany({ where: { businessId: shop.businessId } }),
  );
const credits = async (shop: DemoShop) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.smsCreditAccount.findUnique({
        where: { businessId: shop.businessId },
      }),
    )
  )?.balance ?? 0n;
const saleOf = async (shop: DemoShop, saleId: string) =>
  (await asOwner(shop).get(`/sales/${saleId}`).expect(200)).body as SaleView;
const receiptOf = async (view: SaleView) =>
  (
    await request(app)
      .get(`/v1/receipts/${(view.receiptPath ?? "").replace("/r/", "")}`)
      .expect(200)
  ).body as SaleReceiptView;

describe("a receipt by SMS", () => {
  it("is texted once to the customer's number, for a credit, with the receipt's link", async () => {
    const shop = await shopTexting(5, "  No returns   after 7 days. ");
    const buyer = await customer(shop);
    const record = cashSale(shop, buyer.id);
    const opId = newId();
    expect(await push(shop, record, opId)).toMatchObject({
      receiptSms: "QUEUED",
      status: "APPLIED",
    });
    // The phone sends it again: the sale is one sale, and so is its text.
    await push(shop, record, opId);
    await push(shop, record);

    const view = await saleOf(shop, record.saleId);
    expect(view.receiptSms).toBe("QUEUED");
    const sent = await texts(shop);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      customerId: buyer.id,
      kind: "RECEIPT",
      segments: 1,
      to: buyer.phone,
    });
    expect(sent[0]?.body).toMatch(
      new RegExp(
        `^Receipt from .+: GHS 90\\.00, sale ${record.number}\\. https?://\\S+${view.receiptPath ?? "!"}$`,
      ),
    );
    expect(await credits(shop)).toBe(4n);

    // The page says who it is for only in part, and carries the shop's line.
    const page = await receiptOf(view);
    expect(page.footer).toBe("No returns after 7 days.");
    expect(page.phone).toMatch(/^0\d{2} \*\*\* \d{4}$/);
    expect(page.phone?.slice(-4)).toBe(buyer.phone.slice(-4));
    expect(JSON.stringify(page)).not.toContain("Abena");

    // Once the customer is forgotten, the page shows nothing of their number,
    // and a later sale under their record texts nobody.
    await withTenant(shop.businessId, (tx) =>
      tx.customer.update({
        data: { anonymisedAt: new Date(), phone: `gone-${newId().slice(-11)}` },
        where: {
          businessId_id: { businessId: shop.businessId, id: buyer.id },
        },
      }),
    );
    expect((await receiptOf(view)).phone).toBeNull();
    const after = cashSale(shop, buyer.id);
    await push(shop, after);
    expect(await texts(shop)).toHaveLength(1);
  });

  it("is skipped, and the sale says so, when no credit is left", async () => {
    const shop = await shopTexting(1);
    const buyer = await customer(shop);
    const first = cashSale(shop, buyer.id);
    const second = cashSale(shop, buyer.id);
    await push(shop, first);
    // The phone is told, so it can say receipts are not going out.
    expect(await push(shop, second)).toMatchObject({
      receiptSms: "NO_CREDITS",
      status: "APPLIED",
    });

    expect((await saleOf(shop, first.saleId)).receiptSms).toBe("QUEUED");
    const skipped = await saleOf(shop, second.saleId);
    expect(skipped).toMatchObject({
      receiptSms: "NO_CREDITS",
      status: "COMPLETED",
    });
    expect(skipped.receiptPath).toMatch(/^\/r\//);
    expect(await texts(shop)).toHaveLength(1);
    expect(await credits(shop)).toBe(0n);
  });

  it("is not due with receipts off, or for a sale to nobody known", async () => {
    const off = await createDemoShop(opsDb, { onHand: 100_000n });
    await withTenant(off.businessId, (tx) =>
      addCredits(tx, "GRANT", { businessId: off.businessId, credits: 5n }),
    );
    const known = await customer(off);
    const quiet = cashSale(off, known.id);
    await push(off, quiet);
    expect((await saleOf(off, quiet.saleId)).receiptSms).toBeNull();
    expect(
      (await receiptOf(await saleOf(off, quiet.saleId))).footer,
    ).toBeNull();

    const on = await shopTexting(5);
    const nobody = cashSale(on, null);
    await push(on, nobody);
    expect((await saleOf(on, nobody.saleId)).receiptSms).toBeNull();
    expect((await receiptOf(await saleOf(on, nobody.saleId))).phone).toBeNull();
    expect(await texts(off)).toHaveLength(0);
    expect(await texts(on)).toHaveLength(0);
    expect(await credits(on)).toBe(5n);
  });
});

describe("receipt settings", () => {
  it("are off until the owner turns them on, and only the owner changes them, audited", async () => {
    const shop = await shopWithOwner(app);
    const settings = `${shop.path}/receipt-settings`;
    expect((await shop.owner.as.get(settings).expect(200)).body).toEqual({
      footer: null,
      sms: false,
    });
    expect(
      (
        await shop.owner.as
          .put(settings, { footer: " Thank you,  come again ", sms: true })
          .expect(200)
      ).body,
    ).toEqual({ footer: "Thank you, come again", sms: true });
    expect((await shop.owner.as.get(settings).expect(200)).body).toEqual({
      footer: "Thank you, come again",
      sms: true,
    });
    const audit = await opsDb.auditEvent.findFirst({
      orderBy: { id: "desc" },
      where: {
        action: "receipt_settings.changed",
        businessId: shop.businessId,
      },
    });
    expect(audit).toMatchObject({
      after: { footer: "Thank you, come again", sms: true },
      before: { footer: null, sms: false },
    });

    await shop.owner.as
      .put(settings, { footer: "x".repeat(161), sms: true })
      .expect(400);
    await shop.owner.as.put(settings, { sms: true }).expect(400);
    const manager = await shop.join("MANAGER");
    await manager.as.get(settings).expect(403);
    await manager.as.put(settings, { footer: null, sms: false }).expect(403);
    const other = await shopWithOwner(app);
    await other.owner.as.get(settings).expect(404);
    await other.owner.as
      .put(settings, { footer: null, sms: false })
      .expect(404);
    expect((await shop.owner.as.get(settings).expect(200)).body).toEqual({
      footer: "Thank you, come again",
      sms: true,
    });
  });
});
