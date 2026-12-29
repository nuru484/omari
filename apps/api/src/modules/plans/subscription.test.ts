import {
  type ChargePaper,
  type DigitalSaleRecordWire,
  newId,
  type PayView,
  type PullPage,
  type SubscriptionView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { caller } from "../../../test/person";
import { payOnPage } from "../../../test/pay";
import { onPlan, shopWithOwner, stepUp } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";
import { cycleSubscriptions, monthAfter } from "./subscription";

/*
 * Subscriptions (design 4.6, 7.25, build plan 8.2): a trial from approval,
 * an invoice texted to the owner before the paid time ends, grace, then a
 * suspension that turns off mobile money and messages to customers and
 * nothing else. A suspended merchant still sells for cash and takes every
 * record out (Phase 8's exit criteria).
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const DAY = 86_400_000;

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
const codeOf = (response: { body: unknown }) =>
  (response.body as { code?: string }).code;

const subscriptionOf = (shop: { businessId: string }) =>
  opsDb.subscription.findUniqueOrThrow({
    where: { businessId: shop.businessId },
  });
const invoicesOf = (shop: { businessId: string }) =>
  opsDb.platformCharge.findMany({
    orderBy: { createdAt: "asc" },
    where: { businessId: shop.businessId, kind: "SUBSCRIPTION" },
  });
const textsTo = async (shop: DemoShop) => {
  const { phone } = await opsDb.person.findUniqueOrThrow({
    where: { id: shop.personId },
  });
  return sentSms.filter((sms) => sms.to === phone).map((sms) => sms.text);
};
const cycle = (shop: { businessId: string }, at: Date) =>
  cycleSubscriptions({ businessId: shop.businessId }, at);

/** A shop on a plan of GHS 100.00 a month, its trial started now. */
async function paying(): Promise<DemoShop> {
  const shop = await createDemoShop(opsDb);
  await onPlan(shop.businessId, {});
  await opsDb.plan.updateMany({
    data: { price: 10_000n },
    where: { subscriptions: { some: { businessId: shop.businessId } } },
  });
  await cycle(shop, new Date());
  return shop;
}

let counter = 0;
const digital = (shop: DemoShop): DigitalSaleRecordWire => ({
  customerId: null,
  kind: "BASKET",
  lines: [
    {
      count: "1000",
      discount: "0",
      factor: "1000",
      id: newId(),
      lineTotal: "4500",
      name: "Milo 400g, piece",
      unitId: shop.variantId,
      unitPrice: "4500",
      variantId: shop.variantId,
    },
  ],
  note: null,
  number: `S8-${String(800_000 + ++counter)}`,
  overrideId: null,
  saleId: newId(),
  sellAnyway: false,
  tenders: [{ amount: "4500", id: newId(), method: "QR", reference: null }],
  total: "4500",
});

/** Pays an invoice on its page, as the owner would on the web. */
const pay = (shop: DemoShop, payToken: string) =>
  payOnPage(app, shop.businessId, payToken);

/** What an invoice and its receipt print, for whoever holds the link. */
const paperOf = async (payToken = "") =>
  (await request(app).get(`/v1/pay/${payToken}/paper`).expect(200))
    .body as ChargePaper;

describe("a month", () => {
  it("is the same day next month, or that month's last day", () => {
    expect(monthAfter(new Date("2026-01-31T10:00:00Z")).toISOString()).toBe(
      "2026-02-28T10:00:00.000Z",
    );
    expect(monthAfter(new Date("2028-01-31T10:00:00Z")).toISOString()).toBe(
      "2028-02-29T10:00:00.000Z",
    );
    expect(monthAfter(new Date("2026-12-15T08:30:00Z")).toISOString()).toBe(
      "2027-01-15T08:30:00.000Z",
    );
  });
});

describe("a subscription", () => {
  it("starts a trial of fourteen days for a business from sign-up, verified or not, and none for one Omari turned away", async () => {
    const now = new Date();
    const shop = await createDemoShop(opsDb, { businessStatus: "DRAFT" });
    const draft = await createDemoShop(opsDb, { businessStatus: "REJECTED" });

    await cycle(shop, now);
    await cycle(draft, now);

    const sub = await subscriptionOf(shop);
    expect(sub.status).toBe("TRIAL");
    expect(sub.paidThrough?.getTime()).toBe(now.getTime() + 14 * DAY);
    expect(
      await opsDb.subscription.findUnique({
        where: { businessId: draft.businessId },
      }),
    ).toBeNull();
  });

  it("raises one invoice before the paid time ends, texts the owner, and takes a month for it", async () => {
    const shop = await paying();
    const { paidThrough: trialEnd } = await subscriptionOf(shop);
    if (!trialEnd) throw new Error("no trial");

    // Eight days before the end: nothing yet.
    await cycle(shop, new Date(trialEnd.getTime() - 8 * DAY));
    expect(await invoicesOf(shop)).toEqual([]);
    // Seven days before: one invoice, texted with its link, however often
    // the cycle runs.
    const week = new Date(trialEnd.getTime() - 7 * DAY);
    await cycle(shop, week);
    await cycle(shop, new Date(week.getTime() + DAY));
    const [invoice, ...more] = await invoicesOf(shop);
    expect(more).toEqual([]);
    expect(invoice).toMatchObject({ amount: 10_000n, status: "OPEN" });
    const texts = await textsTo(shop);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("GHS 100.00");
    expect(texts[0]).toContain(`/pay/${invoice?.payToken ?? ""}`);

    // The page says what is paid for, and who is paid.
    const page = (
      await request(app)
        .get(`/v1/pay/${invoice?.payToken ?? ""}`)
        .expect(200)
    ).body as PayView;
    expect(page).toMatchObject({ amount: "10000", business: "Omari" });
    expect(page.items[0]?.name).toMatch(/ plan, one month$/);

    // Its paper says the month it is for, and is no receipt yet.
    const month = {
      from: trialEnd.toISOString(),
      to: monthAfter(trialEnd).toISOString(),
    };
    const { name } = await opsDb.business.findUniqueOrThrow({
      where: { id: shop.businessId },
    });
    expect(await paperOf(invoice?.payToken)).toMatchObject({
      amount: "10000",
      business: { name },
      covers: month,
      number: invoice?.number,
      paidAt: null,
      paidBy: null,
      state: "OPEN",
    });
    expect(page.receiptPath).toBeNull();

    await pay(shop, invoice?.payToken ?? "");
    // Paid, it is a receipt: how it was paid, the payer's number masked.
    const receipt = await paperOf(invoice?.payToken);
    expect(receipt).toMatchObject({ covers: month, state: "PAID" });
    expect(receipt.paidAt).not.toBeNull();
    expect(receipt.paidBy?.from).toMatch(/^\d{3} \*\*\* \d{4}$/);
    const paidPage = await request(app)
      .get(`/v1/pay/${invoice?.payToken ?? ""}`)
      .expect(200);
    expect((paidPage.body as PayView).receiptPath).toBe(
      `/pay/${invoice?.payToken ?? ""}/pdf?of=receipt`,
    );
    const paid = await subscriptionOf(shop);
    expect(paid.status).toBe("ACTIVE");
    expect(paid.paidThrough?.toISOString()).toBe(
      monthAfter(trialEnd).toISOString(),
    );
    expect((await invoicesOf(shop))[0]?.status).toBe("PAID");
  });

  it("is past due when the paid time ends, and suspended when grace does", async () => {
    const shop = await paying();
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");

    await cycle(shop, new Date(end.getTime() + 1000));
    expect((await subscriptionOf(shop)).status).toBe("PAST_DUE");
    // Everything still works in grace.
    const made = await ownerOf(shop)
      .post("/sales/digital", digital(shop))
      .expect(201);

    await cycle(shop, new Date(end.getTime() + 7 * DAY + 1000));
    expect((await subscriptionOf(shop)).status).toBe("SUSPENDED");
    // A sale made in grace cannot start its payment now.
    const { payToken } = made.body as { payToken: string };
    // A shop's own sale is no invoice of Omari's.
    await request(app).get(`/v1/pay/${payToken}/paper`).expect(404);
    const started = await request(app)
      .post(`/v1/pay/${payToken}/attempts`)
      .send({ msisdn: "0241239867", network: "MTN" });
    expect(codeOf(started)).toBe("SUBSCRIPTION_SUSPENDED");
    const texts = await textsTo(shop);
    expect(texts.at(-1)).toContain(
      "mobile money and messages to customers are off",
    );
  });

  it("when suspended, takes no mobile money and sends no campaigns, and still sells for cash and takes every record out", async () => {
    const shop = await paying();
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");
    await cycle(shop, new Date(end.getTime() + 8 * DAY));
    expect((await subscriptionOf(shop)).status).toBe("SUSPENDED");

    const refused = await ownerOf(shop).post("/sales/digital", digital(shop));
    expect(refused.status).toBe(402);
    expect(codeOf(refused)).toBe("SUBSCRIPTION_SUSPENDED");
    // The phone is told before the cashier tries.
    expect(
      ((await ownerOf(shop).get("/sync/pull").expect(200)).body as PullPage)
        .settings.subscriptionSuspended,
    ).toBe(true);
    // A message to customers cannot start.
    const campaign = await ownerOf(shop).post(
      `/businesses/${shop.businessId}/campaigns`,
      {
        audience: { kind: "ALL" },
        id: newId(),
        sendAt: null,
        text: "Fresh bread today",
      },
    );
    expect(codeOf(campaign)).toBe("MESSAGES_PAUSED");

    // Cash still sells.
    const op = {
      occurredAt: new Date().toISOString(),
      opId: newId(),
      payload: {
        lines: [
          {
            id: newId(),
            lineTotal: "4500",
            name: "Milo 400g",
            quantity: "1000",
            unitPrice: "4500",
            variantId: shop.variantId,
          },
        ],
        number: `S8-${String(900_000 + ++counter)}`,
        saleId: newId(),
        tenders: [{ amount: "4500", id: newId(), method: "CASH" }],
        total: "4500",
      },
      schemaVersion: 1,
      seq: 1,
      type: "sale.record",
    };
    expect(
      (
        await ownerOf(shop)
          .post("/sync/push", { ops: [op] })
          .expect(200)
      ).body,
    ).toEqual({ results: [{ opId: op.opId, status: "APPLIED" }] });
    // Every report still reads and is taken out.
    const day = new Date().toISOString().slice(0, 10);
    await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/reports/sales?from=${day}&to=${day}`)
      .expect(200);
    await ownerOf(shop)
      .post(`/businesses/${shop.businessId}/reports/sales/exports`, {
        format: "CSV",
        from: day,
        to: day,
      })
      .expect(204);

    // Paying the invoice is the way out: a month from now, and mobile
    // money again.
    const [invoice] = await invoicesOf(shop);
    const before = Date.now();
    await pay(shop, invoice?.payToken ?? "");
    const back = await subscriptionOf(shop);
    expect(back.status).toBe("ACTIVE");
    expect(back.paidThrough?.getTime()).toBeGreaterThanOrEqual(
      monthAfter(new Date(before)).getTime(),
    );
    await ownerOf(shop).post("/sales/digital", digital(shop)).expect(201);
  });

  it("on a free plan renews itself, with nothing to pay", async () => {
    const shop = await createDemoShop(opsDb);
    await onPlan(shop.businessId, {});
    await opsDb.plan.updateMany({
      data: { price: 0n },
      where: { subscriptions: { some: { businessId: shop.businessId } } },
    });
    await cycle(shop, new Date());
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");

    await cycle(shop, new Date(end.getTime() + 1000));
    const sub = await subscriptionOf(shop);
    expect(sub.status).toBe("ACTIVE");
    expect(sub.paidThrough?.toISOString()).toBe(
      monthAfter(new Date(end.getTime() + 1000)).toISOString(),
    );
    expect(await invoicesOf(shop)).toEqual([]);
  });

  it("ends when the business closes, with its invoice", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, {});
    await opsDb.plan.updateMany({
      data: { price: 10_000n },
      where: { subscriptions: { some: { businessId: shop.businessId } } },
    });
    await cycle(shop, new Date());
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");
    await cycle(shop, new Date(end.getTime() - DAY));
    expect((await invoicesOf(shop))[0]?.status).toBe("OPEN");

    await stepUp(shop.owner);
    await shop.owner.as.post(`${shop.path}/close`).expect(204);

    expect((await subscriptionOf(shop)).status).toBe("CANCELLED");
    expect((await invoicesOf(shop))[0]?.status).toBe("CANCELLED");
  });
});

describe("the owner's view and Omari's hand", () => {
  it("shows the owner the plan, where paying stands and the invoice to pay; nobody else", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { maxBranches: 3 });
    await opsDb.plan.updateMany({
      data: { price: 10_000n },
      where: { subscriptions: { some: { businessId: shop.businessId } } },
    });
    await cycle(shop, new Date());
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");
    await cycle(shop, new Date(end.getTime() + 1000));

    const view = (
      await shop.owner.as.get(`${shop.path}/subscription`).expect(200)
    ).body as SubscriptionView;
    expect(view).toMatchObject({
      paidThrough: end.toISOString(),
      plan: { maxBranches: 3, price: "10000" },
      status: "PAST_DUE",
      suspendsAt: new Date(end.getTime() + 7 * DAY).toISOString(),
    });
    expect(view.invoices).toHaveLength(1);
    expect(view.invoices[0]).toMatchObject({ amount: "10000", state: "OPEN" });
    expect(view.invoices[0]?.payPath).toMatch(/^\/pay\//);

    const manager = await shop.join("MANAGER");
    await manager.as.get(`${shop.path}/subscription`).expect(403);
  });

  it("lets a person at Omari record a month paid some other way, and give days, each with a reason", async () => {
    const operator = await signedInOperator(app);
    const shop = await paying();
    const { paidThrough: end } = await subscriptionOf(shop);
    if (!end) throw new Error("no trial");
    await cycle(shop, new Date(end.getTime() + 8 * DAY));
    expect((await subscriptionOf(shop)).status).toBe("SUSPENDED");

    const at = `/businesses/${shop.businessId}/subscription`;
    await operator.as
      .post(`${at}/payments`, { reason: "Paid by bank transfer, ref 4471" })
      .expect(204);
    const paid = await subscriptionOf(shop);
    expect(paid.status).toBe("ACTIVE");
    expect((await invoicesOf(shop)).map((invoice) => invoice.status)).toEqual([
      "PAID",
    ]);
    const recorded = await opsDb.auditEvent.findFirstOrThrow({
      where: {
        action: "subscription.payment_recorded",
        resourceId: shop.businessId,
      },
    });
    expect(recorded).toMatchObject({
      actorId: operator.id,
      reason: "Paid by bank transfer, ref 4471",
    });

    await operator.as
      .post(`${at}/time`, { days: 14, reason: "Lost a week to a flood" })
      .expect(204);
    expect((await subscriptionOf(shop)).paidThrough?.getTime()).toBe(
      (paid.paidThrough?.getTime() ?? 0) + 14 * DAY,
    );
    await operator.as.post(`${at}/time`, { days: 0, reason: "x" }).expect(400);
  });
});
