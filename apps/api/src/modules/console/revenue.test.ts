import type { RevenueMonth, RevenueView } from "@omari/core";

import { newId, newToken } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { payOnPage } from "../../../test/pay";
import { caller } from "../../../test/person";
import { onPlan } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Revenue in the console (build plan 8.3): each month's figures equal what
 * Omari's own records come to. Every test shares one database that is
 * never emptied, so this test writes into the oldest month shown, which
 * nothing else writes into, and reads what its rows add.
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

/** The fifteenth of the oldest of the twelve months shown, at noon. */
function oldestMonth(): Date {
  const at = new Date();
  at.setUTCDate(15);
  at.setUTCHours(12, 0, 0, 0);
  at.setUTCMonth(at.getUTCMonth() - 11);
  return at;
}

describe("revenue", () => {
  it("is each month's subscriptions, SMS sold and sent, fees and payouts to Omari, as the records have them", async () => {
    const operator = await signedInOperator(app);
    const at = oldestMonth();
    const month = at.toISOString().slice(0, 7);
    const read = async (): Promise<RevenueMonth> => {
      const view = (await operator.as.get("/revenue").expect(200))
        .body as RevenueView;
      expect(view.months).toHaveLength(12);
      const found = view.months.find((one) => one.month === month);
      if (!found) throw new Error(`no ${month}`);
      return found;
    };
    const before = await read();

    const shop = await createDemoShop(opsDb);
    const planId = await onPlan(shop.businessId, { feeBasisPoints: 150 });
    // A sale paid by mobile money, its confirmation moved into the month:
    // 1.5% of GHS 45.00 is 68 pesewas, rounded.
    const made = await caller(app, {
      Authorization: `Bearer ${shop.deviceToken}`,
      "X-App-Version": "1.0.0",
    })
      .post("/sales/digital", {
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
        number: `R8-${String(Date.now()).slice(-6)}`,
        overrideId: null,
        saleId: newId(),
        sellAnyway: false,
        tenders: [
          { amount: "4500", id: newId(), method: "QR", reference: null },
        ],
        total: "4500",
      })
      .expect(201);
    await payOnPage(
      app,
      shop.businessId,
      (made.body as { payToken: string }).payToken,
    );
    const { businessId } = shop;
    const charge = {
      businessId,
      expiresAt: at,
      paidAt: at,
      status: "PAID" as const,
    };
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
      await tx.platformCharge.createMany({
        data: [
          {
            ...charge,
            amount: 14_950n,
            id: newId(),
            kind: "SUBSCRIPTION",
            number: "P-100001",
            payToken: newToken(),
            planId,
          },
          {
            ...charge,
            amount: 5_000n,
            credits: 1000,
            id: newId(),
            kind: "SMS_CREDITS",
            number: "P-100002",
            payToken: newToken(),
          },
        ],
      });
      const entry = {
        balanceAfter: 0n,
        businessId,
        createdAt: at,
        heldAfter: 0n,
      };
      await tx.smsCreditEntry.createMany({
        data: [
          { ...entry, credits: 40n, id: newId(), type: "CONSUME" },
          { ...entry, credits: 3n, id: newId(), type: "REFUND" },
        ],
      });
      await tx.paymentAttempt.updateMany({
        data: { confirmedAt: at },
        where: { businessId, status: "SUCCEEDED" },
      });
    });
    await opsDb.platformPayout.create({
      data: {
        amount: 140n,
        expected: 150n,
        id: newId(),
        paidAt: at,
        payments: 1,
        provider: "memory",
        providerBatchId: `mem_set_${newId()}`,
      },
    });

    const after = await read();
    const more = (
      key: "amount",
      a: { amount: string },
      b: { amount: string },
    ) => BigInt(a[key]) - BigInt(b[key]);
    expect(more("amount", after.subscriptions, before.subscriptions)).toBe(
      14_950n,
    );
    expect(after.subscriptions.count - before.subscriptions.count).toBe(1);
    expect(more("amount", after.smsSold, before.smsSold)).toBe(5_000n);
    expect(after.smsSold.credits - before.smsSold.credits).toBe(1000);
    expect(after.smsParts - before.smsParts).toBe(37);
    expect(more("amount", after.fees, before.fees)).toBe(68n);
    expect(after.fees.payments - before.fees.payments).toBe(1);
    expect(more("amount", after.paidToOmari, before.paidToOmari)).toBe(140n);
    expect(
      BigInt(after.paidToOmari.expected) - BigInt(before.paidToOmari.expected),
    ).toBe(150n);
  });

  it("is for those who reconcile payments", async () => {
    const operator = await signedInOperator(
      app,
      await roleWith(["plan.manage"]),
    );
    await operator.as.get("/revenue").expect(403);
  });
});
