import {
  newId,
  type PayCodeView,
  type PayView,
  type SaleRow,
  type ShopBasketView,
  type ShopItems,
  type ShopPayView,
} from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { settleCharge } from "./infra/memory-provider";
import { openCustomerSale } from "./shop-code.usecase";
import { startAttempt } from "./start-attempt.usecase";

// Three payments from one sticker and three prompts to one number in ten
// minutes here, so the limits can be met; the shared database has them wide.
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key === "pay.prompts_per_10_minutes.shop_code" ||
      key === "pay.prompts_per_10_minutes.number"
        ? Promise.resolve(3)
        : actual.setting(key),
  };
});

/*
 * A shop's own QR (design 7.13, build plan 4.6, scenario S7): one code per
 * branch, a customer who types what they pay, a sale that is nobody's
 * until it is paid and somebody says what it was for, and the limits that
 * keep a sticker on a wall from being used against strangers' phones.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const errorCode = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
// Counted up from a random start: a number drawn twice in one run has already
// used some of the three prompts it is allowed.
let drawn = randomInt(100_000);
const payer = (ending = "67") =>
  `024${String(drawn++ % 100_000).padStart(5, "0")}${ending}`;
const address = () =>
  `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const codePath = (shop: { branchId: string; businessId: string }) =>
  `/businesses/${shop.businessId}/branches/${shop.branchId}/pay-code`;
const codeOf = async (shop: DemoShop) =>
  (await ownerOf(shop).get(codePath(shop)).expect(200)).body as PayCodeView;
/** The token in a code's path: /shop/<token>. */
const tokenOf = (code: PayCodeView) => code.path.slice("/shop/".length);

const pay = (
  token: string,
  body: { amount: string; msisdn?: string; network?: string },
) =>
  request(app)
    .post(`/v1/shop/${token}/payments`)
    .set("X-Forwarded-For", address())
    .send({ msisdn: payer(), network: "MTN", ...body });

const customerSales = (businessId: string) =>
  withTenant(businessId, (tx) =>
    tx.sale.findMany({ where: { source: "CUSTOMER_INITIATED" } }),
  );

describe("a branch's own code", () => {
  it("is one code, the same for whoever asks, until the owner replaces it", async () => {
    const shop = await createDemoShop(opsDb, { name: "Ama's Provisions" });
    const first = await codeOf(shop);
    expect(first.serial).toMatch(/^[2-9A-HJ-NP-Z]{6}$/);
    expect(first.path).toMatch(/^\/shop\/[\w-]{20,}$/);
    // How a customer with no smartphone pays the same shop.
    const { merchantCode } = await opsDb.business.findUniqueOrThrow({
      where: { id: shop.businessId },
    });
    expect(first.ussd).toEqual({ dial: "*920*77#", shopCode: merchantCode });
    expect(await codeOf(shop)).toEqual(first);
    const atCounter = await ownerOf(shop).get("/pay-code").expect(200);
    expect(atCounter.body).toEqual(first);

    const view = await request(app)
      .get(`/v1/shop/${tokenOf(first)}`)
      .expect(200);
    expect(view.body).toEqual({
      branch: first.branchName,
      business: "Ama's Provisions",
      hasItems: true,
      logoUrl: null,
      maxAmount: "200000",
      minAmount: "100",
      paused: false,
    } satisfies ShopPayView);

    const next = (
      await ownerOf(shop)
        .post(`${codePath(shop)}/rotate`)
        .expect(200)
    ).body as PayCodeView;
    expect(next.serial).not.toBe(first.serial);
    expect(next.path).not.toBe(first.path);
    expect(await codeOf(shop)).toEqual(next);
    // The old sticker opens nothing and takes nothing.
    await request(app)
      .get(`/v1/shop/${tokenOf(first)}`)
      .expect(404);
    await pay(tokenOf(first), { amount: "500" }).expect(404);
    await request(app)
      .get(`/v1/shop/${tokenOf(next)}`)
      .expect(200);

    const audit = await withTenant(shop.businessId, (tx) =>
      tx.auditEvent.findFirst({
        where: { action: "pay_code.rotated", resourceId: shop.branchId },
      }),
    );
    expect(audit).not.toBeNull();
  });

  it("is read by a seller, replaced only by the owner, and never by another business", async () => {
    const shop = await shopWithOwner(app);
    const seller = await shop.join("CASHIER");
    const path = codePath(shop);
    const seen = (await seller.as.get(path).expect(200)).body as PayCodeView;
    const rotate = await seller.as.post(`${path}/rotate`);
    expect(rotate.status).toBe(403);
    expect(((await shop.owner.as.get(path)).body as PayCodeView).serial).toBe(
      seen.serial,
    );

    const other = await shopWithOwner(app);
    expect((await other.owner.as.get(path)).status).toBe(404);
    expect((await other.owner.as.post(`${path}/rotate`)).status).toBe(404);
    // Somebody else's branch under one's own business is no branch at all.
    const crossed = `/businesses/${other.businessId}/branches/${shop.branchId}/pay-code`;
    expect((await other.owner.as.get(crossed)).status).toBe(404);
  });
});

describe("a customer pays from it (S7)", () => {
  it("makes a sale nobody sees until it is paid, then staff say what it was for", async () => {
    const shop = await createDemoShop(opsDb);
    const owner = ownerOf(shop);
    const token = tokenOf(await codeOf(shop));
    const started = await pay(token, { amount: "9000" }).expect(201);
    const { payToken } = started.body as { payToken: string };

    const [sale] = await customerSales(shop.businessId);
    expect(sale).toMatchObject({
      createdBy: null,
      deviceId: null,
      kind: "AMOUNT_ONLY",
      status: "AWAITING_PAYMENT",
      total: 9000n,
    });
    expect(sale?.number).toMatch(/^Q-\d{6}$/);
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { tender: { saleId: sale?.id ?? "" } },
      }),
    );
    expect(attempt).toMatchObject({ amount: 9000n, channel: "QR_STATIC" });

    // Unpaid, it is on nobody's list.
    const unexplained = async () =>
      (
        (await owner.get("/sales/unexplained").expect(200)).body as {
          sales: SaleRow[];
        }
      ).sales;
    const listed = async (query = "") =>
      (
        (await owner.get(`/businesses/${shop.businessId}/sales${query}`))
          .body as { sales: SaleRow[] }
      ).sales;
    expect(await unexplained()).toEqual([]);
    expect((await listed()).map((row) => row.id)).not.toContain(sale?.id);
    const waiting = (await request(app).get(`/v1/pay/${payToken}`).expect(200))
      .body as PayView;
    expect(waiting).toMatchObject({ amount: "9000", state: "WAITING" });

    const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
    await request(app)
      .post("/v1/webhooks/memory")
      .set("Content-Type", "application/json")
      .set("X-Omari-Signature", event.signature)
      .send(event.body)
      .expect(200);
    const paid = (await request(app).get(`/v1/pay/${payToken}`).expect(200))
      .body as PayView;
    expect(paid.state).toBe("PAID");
    expect(paid.receiptPath).toMatch(/^\/r\//);

    // Paid, it waits for someone to say what it was for.
    expect(await unexplained()).toMatchObject([
      {
        byCustomer: true,
        id: sale?.id,
        needsDetails: true,
        seller: null,
        total: "9000",
      },
    ]);
    expect((await listed("?needsDetails=1")).map((row) => row.id)).toContain(
      sale?.id,
    );

    await owner
      .post(`/sales/${sale?.id ?? ""}/details`, {
        id: newId(),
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
      })
      .expect(204);
    expect(await unexplained()).toEqual([]);
    const moved = await withTenant(shop.businessId, (tx) =>
      tx.stockMovement.findMany({
        where: { sourceId: sale?.id ?? "", sourceType: "sale" },
      }),
    );
    expect(moved.map((movement) => movement.quantity)).toEqual([-2000n]);
  });
});

/** A shop with shoes, and things that are not. */
async function shoeShop() {
  const shop = await createDemoShop(opsDb);
  const owner = ownerOf(shop);
  const units = new Map<string, string>();
  for (const [name, price] of [
    ["Green shoes", "12000"],
    ["Shoeler polish", "1500"],
    ["Horseshoe charm", "3000"],
    ["Coca-Cola 500ml", "800"],
    ["Ɔdɔ soap", "600"],
  ] as const) {
    const made = (
      await owner
        .post(`/businesses/${shop.businessId}/products`)
        .send({
          categoryId: null,
          kind: "STOCKED",
          name,
          tracksBatches: false,
          variants: [
            {
              baseUnit: "piece",
              name: null,
              units: [{ barcode: null, factor: "1000", name: "piece", price }],
            },
          ],
        })
        .expect(201)
    ).body as { variants: { units: { id: string }[] }[] };
    units.set(name, made.variants[0]?.units[0]?.id ?? "");
  }
  const token = tokenOf(await codeOf(shop));
  const find = async (search?: string) =>
    (
      await request(app)
        .get(`/v1/shop/${token}/items`)
        .query(search === undefined ? {} : { search })
        .set("X-Forwarded-For", address())
        .expect(200)
    ).body as ShopItems;
  const names = async (search: string) =>
    (await find(search)).items.map((item) => item.name);
  const basket = (items: object[]) =>
    request(app)
      .post(`/v1/shop/${token}/basket`)
      .set("X-Forwarded-For", address())
      .send({ items });
  return { basket, find, names, owner, shop, token, unit: units };
}

describe("picking what was bought, instead of typing a price", () => {
  it("finds things by any part of their name, in any order, however it is spelt", async () => {
    const { find, names } = await shoeShop();
    // The word itself, then what begins with it, then what has it inside.
    expect(await names("shoe")).toEqual([
      "Green shoes",
      "Shoeler polish",
      "Horseshoe charm",
    ]);
    expect(await names("  SHOES green ")).toEqual(["Green shoes"]);
    expect(await names("cocacola")).toEqual(["Coca-Cola 500ml"]);
    expect(await names("coca cola 500")).toEqual(["Coca-Cola 500ml"]);
    expect(await names("odo")).toEqual(["Ɔdɔ soap"]);
    expect(await names("polsh")).toEqual(["Shoeler polish"]);
    expect(await names("zzzzzz")).toEqual([]);
    expect(await names("%' OR 1=1 --")).toEqual([]);
    expect((await find("shoe")).items[0]).toEqual({
      imageUrl: null,
      name: "Green shoes",
      price: "12000",
      unit: "piece",
      unitId: expect.any(String) as string,
    });
    // Nothing sold yet: the first by name, and not said to be recent.
    expect((await find()).recent).toBe(false);
  });

  it("adds them up at the shop's prices, takes that and nothing else, and moves the stock once paid", async () => {
    const { basket, find, owner, shop, token, unit } = await shoeShop();
    const items = [
      { count: 2, unitId: unit.get("Shoeler polish") },
      { count: 1, unitId: unit.get("Coca-Cola 500ml") },
    ];
    const quote = (await basket(items).expect(200)).body as ShopBasketView;
    expect(quote).toMatchObject({ taxAdded: "0", total: "3800" });
    expect(
      quote.lines.map((line) => [line.name, line.count, line.total]),
    ).toEqual([
      ["Shoeler polish", 2, "3000"],
      ["Coca-Cola 500ml", 1, "800"],
    ]);
    const buy = (amount: string) =>
      request(app)
        .post(`/v1/shop/${token}/payments`)
        .set("X-Forwarded-For", address())
        .send({ amount, items, msisdn: payer() });
    const cheap = await buy("100");
    expect([cheap.status, errorCode(cheap)]).toEqual([422, "AMOUNT_MISMATCH"]);
    expect(await customerSales(shop.businessId)).toEqual([]);

    const { payToken } = (await buy("3800").expect(201)).body as {
      payToken: string;
    };
    const view = (await request(app).get(`/v1/pay/${payToken}`).expect(200))
      .body as PayView;
    expect(view.items).toHaveLength(2);
    const [sale] = await customerSales(shop.businessId);
    expect(sale).toMatchObject({ kind: "BASKET", total: 3800n });
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { tender: { saleId: sale?.id ?? "" } },
      }),
    );
    const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
    await request(app)
      .post("/v1/webhooks/memory")
      .set("Content-Type", "application/json")
      .set("X-Omari-Signature", event.signature)
      .send(event.body)
      .expect(200);
    // Staff have nothing left to say about it, and the goods are off the
    // shelf though the book held none.
    expect(
      (await owner.get("/sales/unexplained").expect(200)).body,
    ).toMatchObject({ sales: [] });
    const moved = await withTenant(shop.businessId, (tx) =>
      tx.stockMovement.findMany({ where: { sourceId: sale?.id ?? "" } }),
    );
    expect(moved.map((one) => one.quantity).sort()).toEqual([-1000n, -2000n]);
    // And they are what was bought here lately.
    const lately = await find();
    expect(lately.recent).toBe(true);
    expect(lately.items.map((item) => item.name).sort()).toEqual([
      "Coca-Cola 500ml",
      "Shoeler polish",
    ]);
  });

  it("knows only the shop's own things, still on sale, each named once", async () => {
    const { basket, shop, unit } = await shoeShop();
    const other = await shoeShop();
    const unitId = unit.get("Green shoes") ?? "";
    await basket([{ count: 1, unitId: other.unit.get("Green shoes") }]).expect(
      404,
    );
    await basket([
      { count: 1, unitId },
      { count: 1, unitId },
    ]).expect(400);
    for (const count of [0, -1, 1.5, 1000])
      await basket([{ count, unitId }]).expect(400);
    await basket([]).expect(400);
    await opsDb.$executeRaw`UPDATE selling_unit SET status = 'ARCHIVED' WHERE id = ${unitId}::uuid AND business_id = ${shop.businessId}::uuid`;
    await basket([{ count: 1, unitId }]).expect(404);
    await request(app)
      .get("/v1/shop/0123456789abcdefghijkl/items")
      .set("X-Forwarded-For", address())
      .expect(404);
  });
});

describe("what a sticker on a wall may not do", () => {
  it("takes only an amount a QR takes, and makes no sale of a refused one", async () => {
    const shop = await createDemoShop(opsDb);
    const token = tokenOf(await codeOf(shop));
    await pay(token, { amount: "99" }).expect(400);
    await pay(token, { amount: "200001" }).expect(400);
    await pay(token, { amount: "-500" }).expect(400);
    await pay(token, { amount: "500", msisdn: "12345" }).expect(400);
    await pay("no-such-token-at-all-0000", { amount: "500" }).expect(404);
    expect(await customerSales(shop.businessId)).toEqual([]);
    await pay(token, { amount: "100" }).expect(201);
    await pay(token, { amount: "200000" }).expect(201);
  });

  it("takes nothing for a shop with no wallet or one that is suspended", async () => {
    const bare = await shopWithOwner(app);
    const code = (await bare.owner.as.get(codePath(bare)).expect(200))
      .body as PayCodeView;
    const refused = await pay(tokenOf(code), { amount: "500" });
    expect([refused.status, errorCode(refused)]).toEqual([
      409,
      "NO_ACTIVE_SETTLEMENT_ACCOUNT",
    ]);
    expect(await customerSales(bare.businessId)).toEqual([]);

    const shop = await createDemoShop(opsDb);
    const token = tokenOf(await codeOf(shop));
    await opsDb.business.update({
      data: { status: "SUSPENDED" },
      where: { id: shop.businessId },
    });
    expect((await pay(token, { amount: "500" })).status).toBe(409);
    expect(await customerSales(shop.businessId)).toEqual([]);
  });

  it("stops after so many payments from one sticker in ten minutes", async () => {
    const shop = await createDemoShop(opsDb);
    const token = tokenOf(await codeOf(shop));
    for (let n = 0; n < 3; n++) await pay(token, { amount: "500" }).expect(201);
    const fourth = await pay(token, { amount: "500" });
    expect([fourth.status, errorCode(fourth)]).toEqual([
      429,
      "PAYMENT_RATE_LIMITED",
    ]);
    expect(await customerSales(shop.businessId)).toHaveLength(3);
  });

  it("stops prompts to one number across every shop, before any sale is made", async () => {
    const [one, two] = [
      await createDemoShop(opsDb),
      await createDemoShop(opsDb),
    ];
    const msisdn = payer();
    const first = tokenOf(await codeOf(one));
    const second = tokenOf(await codeOf(two));
    await pay(first, { amount: "500", msisdn }).expect(201);
    await pay(first, { amount: "500", msisdn }).expect(201);
    await pay(second, { amount: "500", msisdn }).expect(201);
    const fourth = await pay(second, { amount: "500", msisdn });
    expect(fourth.status).toBe(429);
    expect(await customerSales(two.businessId)).toHaveLength(1);
  });
});

describe("a burst sent all at once", () => {
  it("sends one number no more prompts than the limit, across shops", async () => {
    const shops = await Promise.all(
      Array.from({ length: 4 }, () => createDemoShop(opsDb)),
    );
    const tokens = await Promise.all(
      shops.map(async (shop) => tokenOf(await codeOf(shop))),
    );
    const msisdn = payer();
    // An earlier run may have drawn this number: the database is never emptied.
    const started = new Date();

    const answers = await Promise.all(
      [...tokens, ...tokens].map((token) =>
        pay(token, { amount: "500", msisdn }),
      ),
    );

    expect(answers.filter(({ status }) => status === 201)).toHaveLength(3);
    expect(
      await opsDb.paymentAttempt.count({
        where: {
          initiatedAt: { gte: started },
          payerMsisdn: `+233${msisdn.slice(1)}`,
        },
      }),
    ).toBe(3);
  });
});

describe("a payment dialled on USSD", () => {
  it("leaves a USSD tender, confirmed by the provider, and shows as one to staff", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await openCustomerSale(
      shop.businessId,
      shop.branchId,
      2500n,
    );
    const tender = () =>
      withTenant(shop.businessId, (tx) =>
        tx.saleTender.findFirstOrThrow({ where: { saleId } }),
      );
    const settle = async (outcome: "failed" | "succeeded") => {
      const attempt = await withTenant(shop.businessId, (tx) =>
        tx.paymentAttempt.findFirstOrThrow({
          orderBy: { initiatedAt: "desc" },
          where: { tender: { saleId } },
        }),
      );
      const event = settleCharge(SECRET, attempt.requestReference, outcome);
      await request(app)
        .post("/v1/webhooks/memory")
        .set("Content-Type", "application/json")
        .set("X-Omari-Signature", event.signature)
        .send(event.body)
        .expect(200);
      return attempt;
    };
    const from = {
      msisdn: `+23324${payer().slice(3)}`,
      network: "MTN" as const,
    };

    // Tried on the page first, declined, then dialled: the tender follows.
    await startAttempt(payToken, from, "QR_STATIC");
    expect((await tender()).method).toBe("QR");
    await settle("failed");
    await startAttempt(payToken, from, "USSD");
    expect(await tender()).toMatchObject({ method: "USSD", status: "PENDING" });
    expect((await settle("succeeded")).channel).toBe("USSD");
    expect(await tender()).toMatchObject({
      evidenceClass: "PROVIDER_VERIFIED",
      method: "USSD",
      status: "CONFIRMED",
    });

    const waiting = await ownerOf(shop).get("/sales/unexplained").expect(200);
    expect((waiting.body as { sales: SaleRow[] }).sales).toMatchObject([
      { byCustomer: true, id: saleId, methods: ["USSD"], total: "2500" },
    ]);
    // Once paid, how it was paid never changes (INV-9).
    await expect(
      withTenant(shop.businessId, async (tx) => {
        const { id } = await tender();
        return tx.saleTender.update({
          data: { method: "QR" },
          where: { businessId_id: { businessId: shop.businessId, id } },
        });
      }),
    ).rejects.toThrow();
  });
});
