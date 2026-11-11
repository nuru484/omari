import {
  newId,
  type PayoutsPending,
  type PayView,
  type SmsCreditsView,
  type SmsPurchaseView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { settleCharge } from "./infra/memory-provider";
import { PLATFORM_PAYEE } from "./platform-charge";

/*
 * Buying SMS credits (design 7.21, build plan 6.5): a payment to Omari
 * itself, on the same page and through the same confirmation as a sale,
 * that gives the credits once and is never part of the business's payouts.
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

const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);

/** A pack on sale: 1,000 credits for GHS 50.00. */
async function pack() {
  const operator = await signedInOperator(app);
  return (
    (
      await operator.as
        .post("/sms-packs", {
          active: true,
          credits: 1000,
          name: `Thousand ${newId().slice(-6)}`,
          position: 5,
          price: "5000",
        })
        .expect(201)
    ).body as { id: string }
  ).id;
}
const credits = async (shop: DemoShop) =>
  (
    await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/sms-credits`)
      .expect(200)
  ).body as SmsCreditsView;

describe("buying SMS credits", () => {
  it("is paid to Omari on the payment page, gives the credits once, and is no part of the payouts", async () => {
    const shop = await createDemoShop(opsDb);
    const packId = await pack();
    const path = `/businesses/${shop.businessId}/sms-credits/purchases`;
    const body = { id: newId(), packId };
    const bought = (await ownerOf(shop).post(path, body).expect(201))
      .body as SmsPurchaseView;
    expect(bought).toMatchObject({
      amount: "5000",
      credits: 1000,
      state: "OPEN",
    });
    expect(bought.number).toMatch(/^P-\d{6}$/);
    // Pressed twice, it is one purchase.
    expect(
      (
        (await ownerOf(shop).post(path, body).expect(201))
          .body as SmsPurchaseView
      ).payPath,
    ).toBe(bought.payPath);
    // Nothing is given until it is paid.
    expect((await credits(shop)).available).toBe("0");

    // The page says who is paid and for what.
    const token = bought.payPath.replace("/pay/", "");
    const page = (await request(app).get(`/v1/pay/${token}`).expect(200))
      .body as PayView;
    expect(page).toMatchObject({
      amount: "5000",
      business: "Omari",
      purpose: "PLATFORM",
      state: "PAYABLE",
    });
    expect(page.items[0]?.name).toBe("1,000 SMS credits");

    // The box for the business's own messages is never taken on it.
    await request(app)
      .post(`/v1/pay/${token}/attempts`)
      .send({ msisdn: "0241231467", network: "MTN", optIn: true })
      .expect(202);
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { platformChargeId: body.id },
      }),
    );
    expect(attempt).toMatchObject({
      amount: 5000n,
      channel: "LINK",
      marketingOptIn: false,
      platformFee: 0n,
      providerPayeeCode: PLATFORM_PAYEE,
      purpose: "PLATFORM",
      settlementAccountId: null,
    });
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));
    // The same event again gives nothing more.
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));

    const after = await credits(shop);
    expect(after.available).toBe("1000");
    expect(
      after.entries.map((entry) => `${entry.type} ${entry.credits}`),
    ).toEqual(["PURCHASE 1000"]);
    expect(
      (
        (await ownerOf(shop).get(`${path}/${body.id}`).expect(200))
          .body as SmsPurchaseView
      ).state,
    ).toBe("PAID");
    expect(
      ((await request(app).get(`/v1/pay/${token}`).expect(200)).body as PayView)
        .state,
    ).toBe("PAID");
    // No customer was made of the payer, and nothing waits to be paid out.
    expect(await withTenant(shop.businessId, (tx) => tx.customer.count())).toBe(
      0,
    );
    const payouts = (
      await ownerOf(shop)
        .get(`/businesses/${shop.businessId}/payouts`)
        .expect(200)
    ).body as PayoutsPending;
    expect(payouts.pending).toEqual({ amount: "0", payments: 0 });
  });

  it("is for who may buy, for a pack on sale, in their own business", async () => {
    const shop = await createDemoShop(opsDb);
    const packId = await pack();
    const path = `/businesses/${shop.businessId}/sms-credits/purchases`;
    expect(
      (await ownerOf(shop).post(path, { id: newId(), packId: newId() })).status,
    ).toBe(404);
    const other = await createDemoShop(opsDb);
    expect(
      (await ownerOf(other).post(path, { id: newId(), packId })).status,
    ).toBe(404);
    const mine = { id: newId(), packId };
    await ownerOf(shop).post(path, mine).expect(201);
    expect((await ownerOf(other).get(`${path}/${mine.id}`)).status).toBe(404);
  });
});
