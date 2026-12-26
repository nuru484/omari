import {
  newId,
  type PayoutView,
  type PayView,
  type RepaymentView,
} from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { caller, signedUp } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { recordSettlement, settleCharge } from "./infra/memory-provider";
import { reconcile } from "./reconcile.usecase";

/*
 * Paying what is owed by a link (design 7.17, build plan 4.10, scenario
 * S11): a member makes a link for a customer's balance, the customer pays
 * it on the payment page, and the provider's word writes a verified
 * payment into their credit book, once.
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
// Ending 67: the memory provider scripts some endings, never this one.
const payer = () => `024${String(randomInt(100_000)).padStart(5, "0")}67`;

/** A customer of the shop who owes it `owes` pesewas, from a sale on credit. */
async function debtor(shop: { businessId: string }, owes: bigint) {
  const id = newId();
  await withTenant(shop.businessId, async (tx) => {
    await tx.customer.create({
      data: {
        businessId: shop.businessId,
        id,
        name: "Kwame Mensah",
        phone: `+23320${String(randomInt(10_000_000)).padStart(7, "0")}`,
      },
    });
    if (owes === 0n) return;
    await tx.creditEntry.create({
      data: {
        amount: owes,
        businessId: shop.businessId,
        customerId: id,
        id: newId(),
        occurredAt: new Date(),
        type: "CHARGE",
      },
    });
    await tx.customer.update({
      data: { balance: owes },
      where: { businessId_id: { businessId: shop.businessId, id } },
    });
  });
  return id;
}

const at = (shop: { businessId: string }, customerId: string) =>
  `/businesses/${shop.businessId}/customers/${customerId}/repayment`;
const ask = async (shop: DemoShop, customerId: string, body: object = {}) =>
  (await ownerOf(shop).post(at(shop, customerId), body).expect(201))
    .body as RepaymentView;
const read = async (shop: DemoShop, customerId: string) =>
  (await ownerOf(shop).get(at(shop, customerId)).expect(200))
    .body as RepaymentView;
const tokenOf = (view: RepaymentView) =>
  (view.link?.path ?? "").slice("/pay/".length);
const page = async (token: string) =>
  (await request(app).get(`/v1/pay/${token}`).expect(200)).body as PayView;
const pay = (token: string) =>
  request(app)
    .post(`/v1/pay/${token}/attempts`)
    .send({ msisdn: payer(), network: "MTN" });
const attemptsOf = (shop: DemoShop) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findMany({ orderBy: { initiatedAt: "asc" } }),
  );
const bookOf = (shop: DemoShop, customerId: string) =>
  withTenant(shop.businessId, async (tx) => ({
    balance: (await tx.customer.findFirstOrThrow({ where: { id: customerId } }))
      .balance,
    entries: await tx.creditEntry.findMany({
      orderBy: { id: "asc" },
      where: { customerId },
    }),
  }));

describe("a customer pays what they owe by a link (S11)", () => {
  it("writes one verified payment in their credit book, and leaves every sale alone", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    const customerId = await debtor(shop, 15_000n);
    expect(await read(shop, customerId)).toEqual({
      balance: "15000",
      customer: { id: customerId, name: "Kwame Mensah" },
      link: null,
    });

    const made = await ask(shop, customerId);
    expect(made.link).toMatchObject({ amount: "15000", state: "WAITING" });
    expect(made.link?.number).toMatch(/^R-\d{6}$/);
    expect(made.link?.path).toMatch(/^\/pay\/[0-9A-Za-z]{22}$/);
    const token = tokenOf(made);

    // The page says who is paid and how much, and nothing of who owes it.
    expect(await page(token)).toEqual({
      amount: "15000",
      business: "Hafsa Stores",
      items: [],
      logoUrl: null,
      number: made.link?.number,
      paused: false,
      purpose: "CREDIT_REPAYMENT",
      receiptPath: null,
      saleTotal: "15000",
      state: "PAYABLE",
    });

    await pay(token).expect(202);
    const [attempt] = await attemptsOf(shop);
    expect(attempt).toMatchObject({
      amount: 15_000n,
      channel: "LINK",
      purpose: "CREDIT_REPAYMENT",
      status: "PENDING",
      tenderId: null,
    });
    expect(attempt?.repaymentId).not.toBeNull();
    expect((await read(shop, customerId)).link?.state).toBe("PAYING");
    // One payment at a time, and a link being paid is not pulled away.
    expect((await pay(token)).status).toBe(409);
    expect(
      (await ownerOf(shop).post(`${at(shop, customerId)}/cancel`)).status,
    ).toBe(409);
    expect((await ownerOf(shop).post(at(shop, customerId), {})).status).toBe(
      409,
    );
    // A prompt is out, which is not payment.
    expect((await bookOf(shop, customerId)).balance).toBe(15_000n);

    const event = settleCharge(
      SECRET,
      attempt?.requestReference ?? "",
      "succeeded",
    );
    await deliver(event);
    await deliver(event);
    const book = await bookOf(shop, customerId);
    expect(book.balance).toBe(0n);
    expect(book.entries).toMatchObject([
      { amount: 15_000n, evidenceClass: "MERCHANT_REPORTED", type: "CHARGE" },
      {
        amount: -15_000n,
        evidenceClass: "PROVIDER_VERIFIED",
        repaymentId: attempt?.repaymentId,
        saleId: null,
        type: "PAYMENT",
      },
    ]);
    expect(await page(token)).toMatchObject({
      paused: false,
      purpose: "CREDIT_REPAYMENT",
      receiptPath: null,
      state: "PAID",
    });
    expect(await read(shop, customerId)).toMatchObject({
      balance: "0",
      link: null,
    });
    // Paid: nothing more to pay, and nothing more to ask for.
    expect((await pay(token)).status).toBe(409);
    expect((await ownerOf(shop).post(at(shop, customerId), {})).status).toBe(
      409,
    );
  });

  it("takes part of what is owed, and lets a declined payment be tried again", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 15_000n);
    const token = tokenOf(await ask(shop, customerId, { amount: "5000" }));
    await pay(token).expect(202);
    const [first] = await attemptsOf(shop);
    await deliver(
      settleCharge(SECRET, first?.requestReference ?? "", "failed"),
    );
    expect((await page(token)).state).toBe("FAILED");
    expect((await bookOf(shop, customerId)).balance).toBe(15_000n);

    await pay(token).expect(202);
    const second = (await attemptsOf(shop))[1];
    await deliver(
      settleCharge(SECRET, second?.requestReference ?? "", "succeeded"),
    );
    expect((await bookOf(shop, customerId)).balance).toBe(10_000n);
    // What is left can be asked for with a new link.
    expect((await ask(shop, customerId)).link?.amount).toBe("10000");
  });

  it("is paid out like any payment, with no sale behind it", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 8000n);
    await pay(tokenOf(await ask(shop, customerId))).expect(202);
    const [attempt] = await attemptsOf(shop);
    await deliver(
      settleCharge(SECRET, attempt?.requestReference ?? "", "succeeded"),
    );
    const paid = (await attemptsOf(shop))[0];
    const account = await opsDb.settlementAccount.findFirstOrThrow({
      where: { businessId: shop.businessId },
    });
    recordSettlement({
      amountMinor: paid?.netAmount ?? 0n,
      payeeCode: account.providerPayeeCode ?? "",
      references: [paid?.requestReference ?? ""],
    });
    expect(
      (await reconcile({ only: shop, trigger: "SCHEDULED" })).counts,
    ).toMatchObject({ exceptions: 0, settled: 1 });
    const listed = await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/payouts`)
      .expect(200);
    const [payout] = (listed.body as { payouts: { id: string }[] }).payouts;
    const opened = await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/payouts/${payout?.id ?? ""}`)
      .expect(200);
    expect((opened.body as PayoutView).covered).toMatchObject([
      { gross: "8000", sale: null },
    ]);
  });
});

describe("a link that cannot take a payment", () => {
  it("is replaced by a new one, and money that still comes for the old one is kept for a person", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 9000n);
    const old = tokenOf(await ask(shop, customerId));
    await pay(old).expect(202);
    const [attempt] = await attemptsOf(shop);
    // The provider says it failed, so the cashier sends a new link.
    await deliver(
      settleCharge(SECRET, attempt?.requestReference ?? "", "failed"),
    );
    const fresh = tokenOf(await ask(shop, customerId));
    expect(fresh).not.toBe(old);
    expect((await page(old)).state).toBe("EXPIRED");
    expect((await pay(old)).status).toBe(410);
    expect((await page(fresh)).state).toBe("PAYABLE");

    // Then the provider says the first payment went through after all.
    await deliver(
      settleCharge(SECRET, attempt?.requestReference ?? "", "succeeded"),
    );
    const book = await bookOf(shop, customerId);
    expect(book.balance).toBe(9000n);
    expect(book.entries.filter((entry) => entry.type === "PAYMENT")).toEqual(
      [],
    );
    const exceptions = await withTenant(shop.businessId, (tx) =>
      tx.paymentException.findMany(),
    );
    expect(exceptions).toMatchObject([
      { attemptId: attempt?.id, kind: "DUPLICATE_PAYMENT", saleId: null },
    ]);
    // The new link still stands.
    expect((await read(shop, customerId)).link?.path).toBe(`/pay/${fresh}`);
  });

  it("never takes an amount that differs from what was asked (INV-12)", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 9000n);
    const token = tokenOf(await ask(shop, customerId));
    await pay(token).expect(202);
    const [attempt] = await attemptsOf(shop);
    await deliver(
      settleCharge(SECRET, attempt?.requestReference ?? "", "succeeded", 8000n),
    );
    expect((await bookOf(shop, customerId)).balance).toBe(9000n);
    const exceptions = await withTenant(shop.businessId, (tx) =>
      tx.paymentException.findMany(),
    );
    expect(exceptions).toMatchObject([{ kind: "AMOUNT_MISMATCH" }]);
    expect((await page(token)).state).toBe("WAITING");
  });

  it("starts nothing once its date has passed, but takes a payment that was started in time", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 6000n);
    const token = tokenOf(await ask(shop, customerId));
    await pay(token).expect(202);
    const [attempt] = await attemptsOf(shop);
    // As the schema owner, inside the business: row-level security binds it too.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`
        UPDATE credit_repayment SET expires_at = now() - interval '1 minute'
        WHERE business_id = ${shop.businessId}::uuid`;
    });
    await deliver(
      settleCharge(SECRET, attempt?.requestReference ?? "", "succeeded"),
    );
    expect((await bookOf(shop, customerId)).balance).toBe(0n);

    // Another customer's link, never opened in time.
    const other = await debtor(shop, 4000n);
    const stale = tokenOf(await ask(shop, other));
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`
        UPDATE credit_repayment SET expires_at = now() - interval '1 minute'
        WHERE business_id = ${shop.businessId}::uuid AND status = 'OPEN'`;
    });
    expect((await page(stale)).state).toBe("EXPIRED");
    expect((await pay(stale)).status).toBe(410);
    expect((await read(shop, other)).link).toBeNull();
    expect((await bookOf(shop, other)).balance).toBe(4000n);
  });
});

describe("who may ask, and for what", () => {
  it("refuses a link for nothing owed, for more than is owed, or with no wallet to pay into", async () => {
    const shop = await createDemoShop(opsDb);
    const owner = ownerOf(shop);
    const square = await debtor(shop, 0n);
    expect((await owner.post(at(shop, square), {})).status).toBe(409);
    const customerId = await debtor(shop, 5000n);
    await owner.post(at(shop, customerId), { amount: "5001" }).expect(400);
    await owner.post(at(shop, customerId), { amount: "0" }).expect(400);
    await owner.post(at(shop, customerId), { amount: "-100" }).expect(400);
    await owner
      .post(at(shop, customerId), { amount: "5000", to: "me" })
      .expect(400);
    expect((await owner.get(at(shop, newId()))).status).toBe(404);
    expect((await read(shop, customerId)).link).toBeNull();

    // A business with nowhere for the money to go makes no link.
    const bare = await shopWithOwner(app);
    const theirs = await debtor(bare, 5000n);
    const refused = await bare.owner.as.post(at(bare, theirs), {});
    expect([refused.status, (refused.body as { code: string }).code]).toEqual([
      409,
      "NO_ACTIVE_SETTLEMENT_ACCOUNT",
    ]);
  });

  it("is for those who may collect credit, in their own business", async () => {
    const shop = await createDemoShop(opsDb);
    const customerId = await debtor(shop, 5000n);
    const path = at(shop, customerId);
    const join = async (role: "CASHIER" | "STOCK_KEEPER") => {
      const person = await signedUp(app);
      await opsDb.membership.create({
        data: {
          businessId: shop.businessId,
          id: newId(),
          name: role,
          personId: person.personId,
          role,
        },
      });
      return person;
    };
    const keeper = await join("STOCK_KEEPER");
    expect((await keeper.as.get(path)).status).toBe(403);
    expect((await keeper.as.post(path, {})).status).toBe(403);
    const stranger = ownerOf(await createDemoShop(opsDb));
    expect((await stranger.get(path)).status).toBe(404);
    expect((await stranger.post(path, {})).status).toBe(404);

    const cashier = await join("CASHIER");
    const made = (await cashier.as.post(path, {}).expect(201))
      .body as RepaymentView;
    expect(made.link?.amount).toBe("5000");
    // Cancelled, the link opens nothing.
    const cancelled = await cashier.as.post(`${path}/cancel`).expect(200);
    expect((cancelled.body as RepaymentView).link).toBeNull();
    expect((await page(tokenOf(made))).state).toBe("EXPIRED");
    const audit = await opsDb.auditEvent.findMany({
      select: { action: true },
      where: {
        action: { startsWith: "credit.repayment_link" },
        businessId: shop.businessId,
      },
    });
    expect(audit.map((one) => one.action).sort()).toEqual([
      "credit.repayment_link_cancelled",
      "credit.repayment_link_made",
    ]);
  });
});
