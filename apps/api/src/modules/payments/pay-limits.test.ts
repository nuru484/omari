import { type DigitalSaleRecordWire, newId, type PayView } from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { settleCharge } from "./infra/memory-provider";

// The test database has these limits set as wide as they go, since every
// file pays from the same few numbers. This file reads the real ones.
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key.startsWith("pay.prompts_per_10_minutes.")
        ? Promise.resolve(actual.SETTINGS[key].default)
        : actual.setting(key),
  };
});

/*
 * The payment page's API as a stranger meets it (design 7.13, build plan
 * 4.5): what it shows, the customer's own choice to hear from the shop,
 * the receipt once paid, and the limits that keep a QR from being used to
 * send prompts to somebody else's phone.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
/** A number nobody else in this database is paying from, ending as scripted. */
// Counted up from a random start, so no number is drawn twice in one run.
let drawn = randomInt(100_000);
const payer = (ending = "67") =>
  `024${String(drawn++ % 100_000).padStart(5, "0")}${ending}`;
const address = () =>
  `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;

let counter = 0;
async function sale(shop: DemoShop, pieces = 1) {
  counter++;
  const total = String(pieces * 4500);
  const record: DigitalSaleRecordWire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(500_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: total, id: newId(), method: "QR", reference: null }],
    total,
  };
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(record)
    .expect(201);
  return {
    payToken: (created.body as { payToken: string }).payToken,
    saleId: record.saleId,
  };
}

const start = (
  payToken: string,
  body: { msisdn: string; network?: string; optIn?: boolean },
  from = address(),
) =>
  request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .set("X-Forwarded-For", from)
    .send({ network: "MTN", ...body });
const page = async (payToken: string) =>
  (await request(app).get(`/v1/pay/${payToken}`).expect(200)).body as PayView;
const attemptOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      orderBy: { initiatedAt: "desc" },
      where: { tender: { saleId } },
    }),
  );
/** Ends the live attempt of a sale as declined, so another may be tried. */
async function decline(shop: DemoShop, saleId: string) {
  const attempt = await attemptOf(shop, saleId);
  const event = settleCharge(SECRET, attempt.requestReference, "failed");
  await request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);
}

describe("what the customer chooses and is shown", () => {
  it("records the opt-in only when the customer ticked it, and leads to the receipt once paid", async () => {
    const shop = await createDemoShop(opsDb, { name: "Ama's Provisions" });
    const quiet = await sale(shop);
    await start(quiet.payToken, { msisdn: payer() }).expect(202);
    expect((await attemptOf(shop, quiet.saleId)).marketingOptIn).toBe(false);

    const keen = await sale(shop, 2);
    const from = address();
    await start(keen.payToken, { msisdn: payer(), optIn: true }, from).expect(
      202,
    );
    const attempt = await attemptOf(shop, keen.saleId);
    expect(attempt).toMatchObject({ clientIp: from, marketingOptIn: true });
    // A truthy string is not a tick.
    const unsure = await sale(shop);
    await start(unsure.payToken, {
      msisdn: payer(),
      optIn: "yes" as unknown as boolean,
    }).expect(400);

    expect(await page(keen.payToken)).toMatchObject({
      receiptPath: null,
      state: "WAITING",
    });
    const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
    await request(app)
      .post("/v1/webhooks/memory")
      .set("Content-Type", "application/json")
      .set("X-Omari-Signature", event.signature)
      .send(event.body)
      .expect(200);
    const paid = await page(keen.payToken);
    expect(paid.state).toBe("PAID");
    expect(paid.receiptPath).toMatch(/^\/r\/[0-9A-Za-z]{22}$/);
    // The receipt opens for whoever holds that link.
    const receipt = await request(app)
      .get(`/v1/receipts/${(paid.receiptPath ?? "").slice(3)}`)
      .expect(200);
    expect(receipt.body).toMatchObject({
      business: "Ama's Provisions",
      tenders: [{ amount: "9000", method: "QR", verified: true }],
      total: "9000",
    });
  });
});

describe("the limits on prompts (design 7.13)", () => {
  it("sends one number three prompts in ten minutes, whichever shop asks", async () => {
    const [a, b] = [await createDemoShop(opsDb), await createDemoShop(opsDb)];
    const victim = payer("00");
    // Three sales, in two shops, each prompting the same stranger's phone.
    for (const shop of [a, b, a]) {
      const one = await sale(shop);
      await start(one.payToken, { msisdn: victim }).expect(202);
    }
    const fourth = await sale(b);
    const refused = await start(fourth.payToken, { msisdn: victim }).expect(
      429,
    );
    expect(code(refused)).toBe("PAYMENT_RATE_LIMITED");
    // Nothing was made for it: no attempt, and the sale can still be paid
    // from the customer's own number.
    expect(
      await withTenant(b.businessId, (tx) =>
        tx.paymentAttempt.count({
          where: { tender: { saleId: fourth.saleId } },
        }),
      ),
    ).toBe(0);
    await start(fourth.payToken, { msisdn: payer() }).expect(202);
  });

  it("lets one sale be tried five times in ten minutes", async () => {
    const shop = await createDemoShop(opsDb);
    const one = await sale(shop);
    for (let tries = 0; tries < 5; tries++) {
      await start(one.payToken, { msisdn: payer("00") }).expect(202);
      await decline(shop, one.saleId);
    }
    expect(
      code(await start(one.payToken, { msisdn: payer() }).expect(429)),
    ).toBe("PAYMENT_RATE_LIMITED");
  });

  it("lets one address start ten prompts in ten minutes", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 40_000n });
    const from = address();
    for (let prompts = 0; prompts < 10; prompts++) {
      const one = await sale(shop);
      await start(one.payToken, { msisdn: payer() }, from).expect(202);
    }
    const next = await sale(shop);
    expect(
      code(await start(next.payToken, { msisdn: payer() }, from).expect(429)),
    ).toBe("PAYMENT_RATE_LIMITED");
    // From somewhere else, the same sale is still payable.
    await start(next.payToken, { msisdn: payer() }).expect(202);
  });
});
