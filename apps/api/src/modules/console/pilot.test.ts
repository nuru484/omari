import type { PilotMeasuresView, PilotWeek, StalePhoneRow } from "@omari/core";

import { newId } from "@omari/core";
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
 * The console while the pilot runs (UI-SPEC 4.10 items 261 and 262). Every
 * test shares one database that is never emptied, so the measures are read
 * for the oldest week shown, which nothing else writes into, before and
 * after this test's own rows.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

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

const queueing = (shop: DemoShop, since: Date, more: object = {}) =>
  opsDb.device.update({
    data: { oldestQueuedAt: since, ...more },
    where: {
      businessId_id: { businessId: shop.businessId, id: shop.deviceId },
    },
  });

describe("GET /v1/console/phones/stale", () => {
  it("lists the phones holding something for more than a day, oldest first, and no other", async () => {
    const operator = await signedInOperator(app);
    const [stale, fresh, revoked] = [
      await createDemoShop(opsDb, { name: "Esi's Cold Store" }),
      await createDemoShop(opsDb),
      await createDemoShop(opsDb, { deviceStatus: "REVOKED" }),
    ];
    const since = new Date(Date.now() - 30 * HOUR);
    await queueing(stale, since, {
      appVersion: "1.2.0",
      lastSeenAt: new Date(Date.now() - 2 * HOUR),
      name: "Counter phone",
      queueLength: 3,
    });
    await queueing(fresh, new Date(Date.now() - 23 * HOUR));
    await queueing(revoked, since);

    // The list is every business's: it is followed page by page.
    const found: StalePhoneRow[] = [];
    let page = "";
    for (let pages = 0; pages < 200; pages++) {
      const { next, phones } = (
        await operator.as.get(`/phones/stale${page}`).expect(200)
      ).body as { next: null | StalePhoneRow; phones: StalePhoneRow[] };
      found.push(...phones);
      if (!next) break;
      page = `?afterDevice=${next.deviceId}&afterTime=${encodeURIComponent(next.oldestQueuedAt)}`;
    }

    expect(found.find((row) => row.businessId === stale.businessId)).toEqual({
      appVersion: "1.2.0",
      branch: "Main shop",
      businessId: stale.businessId,
      businessName: "Esi's Cold Store",
      code: "K7",
      deviceId: stale.deviceId,
      lastSeenAt: expect.any(String) as string,
      name: "Counter phone",
      oldestQueuedAt: since.toISOString(),
      queued: 3,
    });
    const listed = new Set(found.map((row) => row.businessId));
    expect(listed.has(fresh.businessId)).toBe(false);
    expect(listed.has(revoked.businessId)).toBe(false);
    const times = found.map((row) => row.oldestQueuedAt);
    expect(times).toEqual([...times].sort());
    // A number is not on this page: it is on the business's record, for a reason.
    expect(JSON.stringify(found)).not.toMatch(/\+233/);
  });

  it("is for operators who may read merchants", async () => {
    const other = await signedInOperator(app, await roleWith(["audit.read"]));
    await other.as.get("/phones/stale").expect(403);
    await other.as.get("/pilot").expect(403);
  });
});

describe("GET /v1/console/pilot", () => {
  it("counts each week's payments, unmatched payments, stock counts, selling days and messages", async () => {
    const operator = await signedInOperator(app);
    const read = async () => {
      const view = (await operator.as.get("/pilot").expect(200))
        .body as PilotMeasuresView;
      expect(view.weeks).toHaveLength(8);
      const oldest = view.weeks.at(-1);
      if (!oldest) throw new Error("no week");
      return { oldest, view };
    };
    const before = await read();
    // Wednesday noon of the oldest week shown.
    const at = new Date(`${before.oldest.weekStart}T12:00:00Z`);
    at.setUTCDate(at.getUTCDate() + 2);

    const shop = await createDemoShop(opsDb);
    // Two payments customers approved: one final in a minute, one in ten.
    for (let made = 0; made < 2; made++) {
      const { payToken } = await openCustomerSale(
        shop.businessId,
        shop.branchId,
        500n,
      );
      await payOnPage(app, shop.businessId, payToken);
    }
    await inside(shop, async (tx) => {
      const attempts = await tx.paymentAttempt.findMany({
        select: { id: true },
        where: { businessId: shop.businessId },
      });
      for (const [index, attempt] of attempts.entries())
        await tx.$executeRaw`
          UPDATE payment_attempt
          SET initiated_at = ${at}, confirmed_at = ${new Date(at.getTime() + (index === 0 ? 60_000 : 600_000))}
          WHERE id = ${attempt.id}::uuid`;
      await tx.paymentException.createMany({
        data: (
          ["ORPHAN_PROVIDER_TXN", "DUPLICATE_PAYMENT", "LATE_SUCCESS"] as const
        ).map((kind) => ({
          businessId: shop.businessId,
          createdAt: at,
          detail: {},
          id: newId(),
          kind,
        })),
      });
      // Three counts of the shop's one item: two found what the book said.
      for (const [index, counted] of [20_000n, 20_000n, 19_000n].entries()) {
        const stocktakeId = newId();
        await tx.stocktake.create({
          data: {
            branchId: shop.branchId,
            businessId: shop.businessId,
            id: stocktakeId,
            number: `ST-00000${String(index + 1)}`,
            startedAt: at,
            startedBy: shop.membershipId,
          },
        });
        await tx.stocktakeLine.create({
          data: {
            book: 20_000n,
            businessId: shop.businessId,
            counted,
            countedAt: at,
            countedBy: shop.membershipId,
            id: newId(),
            stocktakeId,
            variantId: shop.variantId,
          },
        });
        // Finished, once its count is in: a branch has one count open at a time.
        await tx.stocktake.update({
          data: { closedAt: at, status: "POSTED" },
          where: {
            businessId_id: { businessId: shop.businessId, id: stocktakeId },
          },
        });
      }
      // Sold on five days of the week; a sixth day with nothing sold does not count.
      await tx.dailyBranchRollup.createMany({
        data: [0, 1, 2, 3, 4, 5].map((day) => ({
          branchId: shop.branchId,
          businessDate: new Date(
            Date.parse(`${before.oldest.weekStart}T00:00:00Z`) + day * DAY,
          ),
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
          sales: day === 5 ? 0 : 3,
          tax: 0n,
          total: 0n,
          verified: 0n,
        })),
      });
      const message = {
        body: "Thank you",
        businessId: shop.businessId,
        createdAt: at,
        kind: "RECEIPT" as const,
        segments: 1,
        to: "+233241234567",
      };
      await tx.smsMessage.createMany({
        data: [
          ...[1, 2, 3].map(() => ({
            ...message,
            id: newId(),
            sentAt: at,
            status: "DELIVERED" as const,
          })),
          { ...message, id: newId(), sentAt: at, status: "SENT" as const },
          // A provider took it and later said it did not arrive: accepted, not delivered.
          { ...message, id: newId(), sentAt: at, status: "FAILED" as const },
          // No provider ever took it.
          { ...message, id: newId(), status: "FAILED" as const },
        ],
      });
    });

    const after = await read();
    const more = (pick: (week: PilotWeek) => number) =>
      pick(after.oldest) - pick(before.oldest);
    expect(more((w) => w.payments.approved)).toBe(2);
    expect(more((w) => w.payments.withinFiveMinutes)).toBe(1);
    expect(more((w) => w.unmatched.orphans)).toBe(1);
    expect(more((w) => w.unmatched.duplicates)).toBe(1);
    expect(more((w) => w.stock.counted)).toBe(3);
    expect(more((w) => w.stock.matched)).toBe(2);
    expect(more((w) => w.usage.sellingFiveDays)).toBe(1);
    expect(more((w) => w.sms.accepted)).toBe(5);
    expect(more((w) => w.sms.delivered)).toBe(3);
    expect(after.view.approvedBusinesses).toBeGreaterThanOrEqual(
      after.oldest.usage.sellingFiveDays,
    );
    // This week first, each a Monday, a week apart.
    const starts = after.view.weeks.map((week) => week.weekStart);
    expect(new Date(`${starts[0] ?? ""}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(Date.parse(starts[0] ?? "") - Date.parse(starts[7] ?? "")).toBe(
      49 * DAY,
    );
  });
});
