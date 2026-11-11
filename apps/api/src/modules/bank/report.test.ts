import type { BankExport, BankReadView, BankReport } from "@omari/core";

import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { signedInBankUser, type TestBankUser } from "../../../test/bank";
import { ownerDb } from "../../../test/db";
import { shopWithOwner, stepUp, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * What a bank sees of a business that authorised it (design 7.28, build
 * plan 10.3): sales by month, always split by what stands behind them,
 * the weekly pattern, what changed sales afterwards, stock activity only
 * when the business allowed it, and what the figures cover. Nothing of any
 * customer, and no score.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const DAY = 24 * 3_600_000;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

type Inside = Parameters<Parameters<typeof ownerDb.$transaction>[0]>[0];
/** As the schema owner, inside the business: row-level security binds it too. */
const inside = <T>(shop: TestShop, work: (tx: Inside) => Promise<T>) =>
  ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
    return work(tx);
  });

/** A day some whole months back, on the given day of that month, at noon UTC. */
function monthsAgo(months: number, dayOfMonth: number): Date {
  const at = new Date();
  at.setUTCHours(12, 0, 0, 0);
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() - months);
  at.setUTCDate(dayOfMonth);
  return at;
}
const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** A day's figures at the shop's branch. */
const day = (
  shop: TestShop,
  date: Date,
  figures: {
    credit?: bigint;
    reported?: bigint;
    returned?: bigint;
    returns?: number;
    sales: number;
    verified?: bigint;
  },
) => {
  const [verified, reported, credit] = [
    figures.verified ?? 0n,
    figures.reported ?? 0n,
    figures.credit ?? 0n,
  ];
  return {
    branchId: shop.branchId,
    businessDate: date,
    businessId: shop.businessId,
    cost: 0n,
    costed: 0n,
    credit,
    detailed: 0n,
    discount: 0n,
    expenseCount: 0,
    expenses: 0n,
    flagged: 0,
    reported,
    returned: figures.returned ?? 0n,
    returnedTax: 0n,
    returns: figures.returns ?? 0,
    sales: figures.sales,
    tax: 0n,
    total: verified + reported + credit,
    verified,
  };
};

async function authorise(
  shop: TestShop,
  officer: TestBankUser,
  terms: object = {},
): Promise<void> {
  await stepUp(shop.owner);
  await shop.owner.as
    .post(`${shop.path}/bank-access`, {
      bankId: officer.bankId,
      days: 365,
      historyMonths: 12,
      scope: "SALES",
      ...terms,
    })
    .expect(201);
}
const read = async (officer: TestBankUser, shop: TestShop, query = "") =>
  (
    await officer.as
      .get(`/businesses/${shop.businessId}/report${query}`)
      .expect(200)
  ).body as BankReport;

describe("a bank's report on a business", () => {
  it("gives each month split by what stands behind it, the weekly pattern and what covers it, and nothing of any customer", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    // Two months ago: two selling days. Last month: one. A day 14 months ago is out of reach.
    const [first, second, third, old] = [
      monthsAgo(2, 5),
      monthsAgo(2, 6),
      monthsAgo(1, 10),
      monthsAgo(14, 10),
    ];
    await inside(shop, async (tx) => {
      await tx.dailyBranchRollup.createMany({
        data: [
          day(shop, first, {
            credit: 2_000n,
            reported: 10_000n,
            sales: 4,
            verified: 8_000n,
          }),
          day(shop, second, { reported: 5_000n, sales: 1 }),
          day(shop, third, {
            returned: 1_500n,
            returns: 1,
            sales: 2,
            verified: 30_000n,
          }),
          // A day with a return and no sale is not a selling day.
          day(shop, monthsAgo(1, 11), { returned: 500n, returns: 1, sales: 0 }),
          day(shop, old, { reported: 99_999n, sales: 9 }),
        ],
      });
      // A customer, to prove nothing of them is ever shown.
      await tx.customer.create({
        data: {
          businessId: shop.businessId,
          id: newId(),
          name: "Kwabena Private-Customer",
          phone: "+233209876543",
        },
      });
    });
    await authorise(shop, officer);

    const report = await read(officer, shop);

    // Every month of the period, oldest first, a year back to today.
    const today = new Date().toISOString().slice(0, 10);
    expect(report.period.to).toBe(today);
    expect(report.months.length).toBeGreaterThanOrEqual(12);
    expect(report.months.at(-1)?.month).toBe(today.slice(0, 7));
    const months = report.months.map((month) => month.month);
    expect(months).toEqual([...months].sort());
    expect(months).not.toContain(monthOf(old));

    const of = (date: Date) =>
      report.months.find((month) => month.month === monthOf(date));
    expect(of(first)).toMatchObject({
      credit: "2000",
      reported: "15000",
      returned: "0",
      returns: 0,
      sales: 5,
      sellingDays: 2,
      total: "25000",
      verified: "8000",
    });
    expect(of(third)).toMatchObject({
      reported: "0",
      returned: "2000",
      returns: 2,
      sales: 2,
      sellingDays: 1,
      total: "30000",
      verified: "30000",
    });
    // A month with nothing sold is still there, as nothing.
    const empty = report.months.find(
      (month) => ![monthOf(first), monthOf(third)].includes(month.month),
    );
    expect(empty).toMatchObject({ sales: 0, sellingDays: 0, total: "0" });
    expect(empty?.days).toBeGreaterThan(0);

    // The week: all seven days, Monday first, summing to the same sales.
    expect(report.weekdays.map((weekday) => weekday.day)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(report.weekdays.reduce((sum, w) => sum + w.sales, 0)).toBe(7);
    const isoDay = (date: Date) => date.getUTCDay() || 7;
    expect(
      report.weekdays.find((weekday) => weekday.day === isoDay(third)),
    ).toMatchObject({ sellingDays: expect.any(Number) as number });

    expect(report.business.name).toBe("Adwoa's Provisions");
    expect(report.terms).toMatchObject({ historyMonths: 12, scope: "SALES" });
    // Sales only: nothing of stock.
    expect(report.stock).toBeNull();
    expect(report.coverage).toMatchObject({
      firstSaleOn: old.toISOString().slice(0, 10),
      unsyncedPhones: 0,
      updating: false,
    });

    // Nothing of any customer, and nothing that judges.
    const whole = JSON.stringify(report);
    expect(whole).not.toMatch(/Kwabena|\+233|customer/i);
    expect(whole).not.toMatch(/score|rating|recommend/i);
  });

  it("reaches back only as far as the business allowed", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const old = monthsAgo(5, 10);
    await inside(shop, (tx) =>
      tx.dailyBranchRollup.createMany({
        data: [day(shop, old, { reported: 7_000n, sales: 1 })],
      }),
    );

    await authorise(shop, officer, { historyMonths: 3 });
    const short = await read(officer, shop);
    expect(short.months.map((month) => month.month)).not.toContain(
      monthOf(old),
    );
    expect(short.months.length).toBeLessThanOrEqual(4);
    const reach = Date.parse(short.period.to) - Date.parse(short.period.from);
    expect(Math.round(reach / DAY)).toBeGreaterThanOrEqual(89);
    expect(Math.round(reach / DAY)).toBeLessThanOrEqual(92);

    await authorise(shop, officer, { historyMonths: 6 });
    const longer = await read(officer, shop);
    expect(
      longer.months.find((month) => month.month === monthOf(old)),
    ).toMatchObject({ reported: "7000", sales: 1 });
  });

  it("names refunds, corrections and reversals apart, and shows stock activity only when the business allowed it", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const at = monthsAgo(1, 12);
    const variantId = newId();
    await inside(shop, async (tx) => {
      const productId = newId();
      await tx.product.create({
        data: { businessId: shop.businessId, id: productId, name: "Milo 400g" },
      });
      await tx.variant.create({
        data: { businessId: shop.businessId, id: variantId, productId },
      });
      await tx.dailyProductRollup.createMany({
        data: [
          {
            branchId: shop.branchId,
            businessDate: at,
            businessId: shop.businessId,
            cost: 0n,
            costed: 0n,
            discount: 0n,
            quantity: 3_000n,
            returnedAmount: 0n,
            returnedQuantity: 0n,
            revenue: 13_500n,
            variantId,
          },
        ],
      });
      await tx.stockReceipt.createMany({
        data: [1, 2].map(() => ({
          branchId: shop.branchId,
          businessId: shop.businessId,
          id: newId(),
          receivedAt: at,
          receivedBy: shop.owner.membershipId,
        })),
      });
      await tx.stockAdjustment.create({
        data: {
          adjustedAt: at,
          adjustedBy: shop.owner.membershipId,
          branchId: shop.branchId,
          businessId: shop.businessId,
          id: newId(),
          quantity: -1_000n,
          reason: "DAMAGE",
          variantId,
        },
      });
    });

    // Sales only: stock is not shown at all.
    await authorise(shop, officer);
    expect((await read(officer, shop)).stock).toBeNull();

    await authorise(shop, officer, { scope: "SALES_AND_STOCK" });
    const report = await read(officer, shop);
    expect(report.stock?.map((month) => month.month)).toEqual(
      report.months.map((month) => month.month),
    );
    expect(report.stock?.find((month) => month.month === monthOf(at))).toEqual({
      adjustments: 1,
      counts: 0,
      month: monthOf(at),
      productsSold: 1,
      receipts: 2,
    });
    // Counts of what was recorded: never a quantity, a price or a cost.
    expect(JSON.stringify(report.stock)).not.toMatch(/13500|3000|Milo/);
    expect(report.adjustments).toEqual({
      corrections: { count: 0, total: "0" },
      refunds: { count: 0, total: "0" },
      reversals: { count: 0, total: "0" },
    });

    // A sale with two goods returned, and one entered by mistake and taken back.
    await inside(shop, async (tx) => {
      const saleId = newId();
      await tx.sale.create({
        data: {
          branchId: shop.branchId,
          businessDate: at,
          businessId: shop.businessId,
          completedAt: at,
          id: saleId,
          kind: "AMOUNT_ONLY",
          number: "K7-000001",
          occurredAt: at,
          // No phone made it: as a payment from the shop's own QR is not.
          source: "CUSTOMER_INITIATED",
          status: "COMPLETED",
          total: 20_000n,
        },
      });
      await tx.saleReturn.createMany({
        data: (
          [
            ["DAMAGED", 3_000n],
            ["CHANGED_MIND", 2_500n],
            ["MISTAKE", 9_000n],
          ] as const
        ).map(([reason, total]) => ({
          branchId: shop.branchId,
          businessId: shop.businessId,
          createdAt: at,
          createdBy: shop.owner.membershipId,
          id: newId(),
          reason,
          saleId,
          total,
        })),
      });
    });
    expect((await read(officer, shop)).adjustments).toEqual({
      corrections: { count: 1, total: "9000" },
      refunds: { count: 2, total: "5500" },
      reversals: { count: 0, total: "0" },
    });
  });

  it("writes down each look and each copy taken, with the bank's reference, where the owner sees them", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    await authorise(shop, officer);

    await read(officer, shop, "?reference=LA-2026-0042");
    const copy = (
      await officer.as
        .post(`/businesses/${shop.businessId}/report/export`, {
          format: "PRINT",
          reference: "LA-2026-0042",
        })
        .expect(200)
    ).body as BankExport;
    // The copy says who took it, of which business, for which bank, and when.
    expect(copy.watermark).toEqual({
      at: expect.any(String) as string,
      bank: officer.bankName,
      business: "Adwoa's Provisions",
      reader: "Test Officer",
      reference: "LA-2026-0042",
    });
    expect(copy.report.months.length).toBeGreaterThan(0);

    const { reads } = (
      await shop.owner.as.get(`${shop.path}/bank-access/reads`).expect(200)
    ).body as { reads: BankReadView[] };
    expect(
      reads.map(({ kind, reference, what }) => [kind, what, reference]),
    ).toEqual([
      ["EXPORT", "report", "LA-2026-0042"],
      ["VIEW", "report", "LA-2026-0042"],
    ]);
  });

  it("is refused to a bank the business does not authorise, and once access has ended", async () => {
    const shop = await shopWithOwner(app);
    const officer = await signedInBankUser(app);
    const elsewhere = await signedInBankUser(app);
    const report = `/businesses/${shop.businessId}/report`;
    await officer.as.get(report).expect(404);
    await authorise(shop, officer);
    await elsewhere.as.get(report).expect(404);
    await elsewhere.as.post(`${report}/export`, { format: "CSV" }).expect(404);

    const [standing] = (
      (await shop.owner.as.get(`${shop.path}/bank-access`).expect(200))
        .body as { authorisations: { id: string }[] }
    ).authorisations;
    await shop.owner.as
      .post(`${shop.path}/bank-access/${standing?.id ?? ""}/end`)
      .expect(204);
    await officer.as.get(report).expect(403);
    await officer.as.post(`${report}/export`, { format: "CSV" }).expect(403);
  });
});
