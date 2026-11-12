import { newId, type PlatformReport } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { payOnPage } from "../../../test/pay";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { openCustomerSale } from "../payments";

/*
 * The console's report on the whole platform. Every test shares one
 * database that is never emptied, so the report is read for two days long
 * ago, picked afresh each run, before and after this test's own rows.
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

/** As the schema owner, inside the business: row-level security binds it too. */
const inside = <T>(
  shop: DemoShop,
  work: (
    tx: Parameters<Parameters<typeof ownerDb.$transaction>[0]>[0],
  ) => Promise<T>,
) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    return work(tx);
  });

const rollup = (shop: DemoShop, day: Date, figures: object) => ({
  branchId: shop.branchId,
  businessDate: day,
  businessId: shop.businessId,
  cost: 0n,
  costed: 0n,
  credit: 0n,
  detailed: 0n,
  discount: 0n,
  expenseCount: 0,
  expenses: 0n,
  flagged: 0,
  reported: 0n,
  returned: 0n,
  returnedTax: 0n,
  returns: 0,
  sales: 0,
  tax: 0n,
  total: 0n,
  verified: 0n,
  ...figures,
});

describe("GET /v1/console/reports/platform", () => {
  it("adds up every business's days, payments and messages for the period, and nothing outside it", async () => {
    const operator = await signedInOperator(app);
    // Two days between 2000 and 2015, where nothing else writes.
    const first = new Date(
      Date.UTC(2000, 0, 1) + Math.floor(Math.random() * 5400) * DAY,
    );
    const [from, to] = [first, new Date(first.getTime() + DAY)].map((day) =>
      day.toISOString().slice(0, 10),
    );
    const read = async () =>
      (
        await operator.as
          .get(`/reports/platform?from=${from ?? ""}&to=${to ?? ""}`)
          .expect(200)
      ).body as PlatformReport;
    const before = await read();

    const [big, small] = [
      await createDemoShop(opsDb, { name: "Esi's Cold Store" }),
      await createDemoShop(opsDb),
    ];
    const noon = new Date(first.getTime() + DAY / 2);
    await inside(big, async (tx) => {
      await tx.dailyBranchRollup.createMany({
        data: [
          rollup(big, first, {
            credit: 500n,
            reported: 3_000n,
            sales: 4,
            total: 5_000n,
            verified: 1_500n,
          }),
          rollup(big, new Date(first.getTime() + DAY), {
            reported: 2_000n,
            returned: 300n,
            returns: 1,
            sales: 1,
            total: 2_000n,
          }),
          // The day after the period: not in it.
          rollup(big, new Date(first.getTime() + 2 * DAY), {
            sales: 9,
            total: 90_000n,
          }),
        ],
      });
      const message = {
        body: "Thank you",
        businessId: big.businessId,
        createdAt: noon,
        kind: "RECEIPT" as const,
        segments: 1,
        sentAt: noon,
        to: "+233241234567",
      };
      await tx.smsMessage.createMany({
        data: [
          { ...message, id: newId(), status: "DELIVERED" as const },
          { ...message, id: newId(), status: "DELIVERED" as const },
          { ...message, id: newId(), status: "SENT" as const },
          { ...message, id: newId(), status: "FAILED" as const },
        ],
      });
      await tx.verificationCase.upsert({
        create: {
          businessId: big.businessId,
          decidedAt: noon,
          submittedAt: noon,
        },
        update: { decidedAt: noon, submittedAt: noon },
        where: { businessId: big.businessId },
      });
    });
    await inside(small, (tx) =>
      tx.dailyBranchRollup.createMany({
        data: [
          rollup(small, first, { reported: 1_000n, sales: 2, total: 1_000n }),
          // Open that day and sold nothing: not a business that sold.
          rollup(small, new Date(first.getTime() + DAY), { expenses: 100n }),
        ],
      }),
    );
    // Two payments customers approved, started inside the period.
    for (let made = 0; made < 2; made++) {
      const { payToken } = await openCustomerSale(
        small.businessId,
        small.branchId,
        500n,
      );
      await payOnPage(app, small.businessId, payToken);
    }
    const fees = await inside(small, async (tx) => {
      await tx.$executeRaw`
        UPDATE payment_attempt SET initiated_at = ${noon}
        WHERE business_id = ${small.businessId}::uuid`;
      const sum = await tx.paymentAttempt.aggregate({
        _sum: { platformFee: true },
        where: { businessId: small.businessId },
      });
      return sum._sum.platformFee ?? 0n;
    });

    const after = await read();
    const more = (pick: (report: PlatformReport) => number | string) =>
      Number(pick(after)) - Number(pick(before));
    expect(more((r) => r.totals.sales)).toBe(7);
    expect(more((r) => r.totals.total)).toBe(8_000);
    expect(more((r) => r.totals.verified)).toBe(1_500);
    expect(more((r) => r.totals.reported)).toBe(6_000);
    expect(more((r) => r.totals.credit)).toBe(500);
    expect(more((r) => r.totals.returned)).toBe(300);
    expect(more((r) => r.businesses.selling)).toBe(2);
    expect(more((r) => r.businesses.submitted)).toBe(1);
    expect(more((r) => r.businesses.decided)).toBe(1);
    expect(more((r) => r.messages.sent)).toBe(4);
    expect(more((r) => r.messages.delivered)).toBe(2);
    expect(more((r) => r.messages.failed)).toBe(1);
    expect(more((r) => r.payments.attempts)).toBe(2);
    expect(more((r) => r.payments.succeeded)).toBe(2);
    expect(more((r) => r.payments.amount)).toBe(1_000);
    expect(more((r) => r.payments.fees)).toBe(Number(fees));
    expect(
      after.payments.byNetwork.reduce((sum, row) => sum + row.succeeded, 0),
    ).toBe(after.payments.succeeded);

    // The days, oldest first, each the sum of the businesses' own.
    expect(after.days.map((day) => day.day)).toEqual([from, to]);
    const day = (at: number) => ({
      businesses:
        (after.days[at]?.businesses ?? 0) - (before.days[at]?.businesses ?? 0),
      total:
        Number(after.days[at]?.total ?? 0) -
        Number(before.days[at]?.total ?? 0),
    });
    expect(day(0)).toEqual({ businesses: 2, total: 6_000 });
    expect(day(1)).toEqual({ businesses: 1, total: 2_000 });

    // Who sold most, with what they sold in the period alone.
    expect(after.top.find((row) => row.businessId === big.businessId)).toEqual({
      businessId: big.businessId,
      name: "Esi's Cold Store",
      sales: 5,
      total: "7000",
    });
    const totals = after.top.map((row) => Number(row.total));
    expect(totals).toEqual([...totals].sort((a, b) => b - a));

    // Where businesses stand now is counted whatever the period.
    const approved = after.businesses.byStatus.find(
      (row) => row.status === "APPROVED",
    );
    expect(approved?.count).toBeGreaterThanOrEqual(2);
  });

  it("refuses a period that is out of order, too long or missing", async () => {
    const operator = await signedInOperator(app);
    await operator.as
      .get("/reports/platform?from=2026-02-02&to=2026-02-01")
      .expect(400);
    await operator.as
      .get("/reports/platform?from=2024-01-01&to=2026-01-01")
      .expect(400);
    await operator.as.get("/reports/platform").expect(400);
  });

  it("is refused to an operator who may not read businesses", async () => {
    const operator = await signedInOperator(
      app,
      await roleWith(["plan.manage"]),
    );
    await operator.as
      .get("/reports/platform?from=2026-02-01&to=2026-02-02")
      .expect(403);
  });
});
