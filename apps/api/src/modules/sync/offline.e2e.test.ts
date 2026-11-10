import type { AddressInfo } from "node:net";

import { newId } from "@omari/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Api, ApiError } from "../../../../mobile/src/lib/api";
import { searchLocal } from "../../../../mobile/src/lib/catalogue-local";
import {
  addItem,
  changeLine,
  completeSale,
  emptyDraft,
  writeDraft,
} from "../../../../mobile/src/lib/counter";
import type { Db } from "../../../../mobile/src/lib/db/db";
import { listSales } from "../../../../mobile/src/lib/sales";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { newPhone } from "../../../test/person";
import { approvedShop, phoneAt } from "../../../test/phones";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Phase 3's exit path (build plan 3.5): two phones at one branch sell
 * through hours with no network over the same stock, and nothing is lost,
 * duplicated or silently wrong; and every response can be dropped without
 * a sale being made twice (scenarios S9 and S10).
 */
const server = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
}).listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);
});

/** A shop holding so much Milo, with a ready phone each for its owner and a cashier. */
async function twoPhones(onHand: bigint) {
  const owner = await phoneAt(baseUrl);
  const shop = await approvedShop(owner.personId, onHand);
  await owner.manage.setPin(shop.businessId, "482915");
  const first = await owner.manage.registerDevice(shop.businessId, {
    branchId: shop.branchId,
    name: "Counter phone",
  });
  const number = newPhone();
  await owner.manage.invite(shop.businessId, {
    allBranches: true,
    branchIds: [],
    name: "Kofi",
    phone: number,
    role: "CASHIER",
  });
  const cashier = await phoneAt(baseUrl, number);
  const [offer] = await cashier.manage.myInvitations();
  if (!offer) throw new Error("no invitation");
  await cashier.manage.acceptInvitation(offer);
  await cashier.manage.setPin(shop.businessId, "719203");
  const second = await cashier.manage.registerDevice(shop.businessId, {
    branchId: shop.branchId,
    name: "Kofi's phone",
  });
  await owner.manage.approveDevice(shop.businessId, second.id);
  await syncNow(owner.db, owner.api);
  await syncNow(cashier.db, cashier.api);
  return {
    a: { api: owner.api, code: first.code, db: owner.db },
    b: { api: cashier.api, code: second.code, db: cashier.db },
    shop,
  };
}

/** Sells so many Milo for cash on a phone, with no network involved. */
async function sell(phone: { code: string; db: Db }, pieces: number, at: Date) {
  const [milo] = await searchLocal(phone.db, "milo");
  if (!milo) throw new Error("the phone holds no Milo");
  let draft = addItem(emptyDraft(), milo);
  draft = changeLine(draft, draft.lines[0]?.id ?? "", {
    count: String(pieces * 1000),
  });
  await writeDraft(phone.db, draft);
  return completeSale(
    phone.db,
    phone.code,
    [
      {
        amount: String(pieces * 4500),
        id: newId(),
        method: "CASH",
        reference: null,
      },
    ],
    at,
  );
}

const book = (shop: { businessId: string; variantId: string }) =>
  withTenant(shop.businessId, async (tx) => ({
    exceptions: await tx.stockException.count({
      where: { kind: "NEGATIVE_STOCK" },
    }),
    moved: (
      await tx.stockMovement.aggregate({
        _sum: { quantity: true },
        where: { type: "SALE" },
      })
    )._sum.quantity,
    onHand: (
      await tx.stockPosition.findFirstOrThrow({
        where: { variantId: shop.variantId },
      })
    ).onHand,
    sales: await tx.sale.findMany({
      orderBy: { occurredAt: "asc" },
      select: { flags: true, number: true, occurredAt: true, total: true },
    }),
  }));

/** The phone's API, with the answer to every first try of a push lost on the way back. */
function losingAnswers(api: Api): { api: Api; lost: () => number } {
  const heard = new Set<string>();
  let lost = 0;
  return {
    api: {
      request: async (method, path, body) => {
        const answer = await api.request(method, path, body);
        if (path !== "/sync/push") return answer;
        const key = JSON.stringify(body);
        if (heard.has(key)) return answer;
        // The server did the work; the phone never hears so.
        heard.add(key);
        lost++;
        throw new ApiError(0, "OFFLINE", "No internet");
      },
    },
    lost: () => lost,
  };
}

describe("two phones at one branch, hours without a network", () => {
  it("sell over the same stock, and every sale lands once with the book right", async () => {
    // Twelve pieces on the shelf. Between them the phones sell fourteen.
    const { a, b, shop } = await twoPhones(12_000n);
    const start = Date.now() - 4 * 60 * 60_000;
    const made: { number: string; total: string }[] = [];
    // Four hours in airplane mode: a sale every half hour on each phone.
    for (let n = 0; n < 7; n++) {
      const at = (minutes: number) =>
        new Date(start + (n * 30 + minutes) * 60_000);
      made.push(await sell(a, 1, at(0)), await sell(b, 1, at(10)));
    }
    // Each phone's own shelf count went down by what it sold, and no more.
    expect((await searchLocal(a.db, "milo"))[0]?.onHand).toBe("5000");
    expect((await searchLocal(b.db, "milo"))[0]?.onHand).toBe("5000");
    expect((await book(shop)).sales).toEqual([]);

    // Both come back online. B's answers are lost the first time round.
    expect(await syncNow(a.db, a.api)).toMatchObject({ waiting: 0 });
    const flaky = losingAnswers(b.api);
    expect(await syncNow(b.db, flaky.api)).toMatchObject({
      error: "OFFLINE",
      waiting: 7,
    });
    expect(await syncNow(b.db, flaky.api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    expect(flaky.lost()).toBe(1);
    await syncNow(a.db, a.api);

    const after = await book(shop);
    // Nothing lost, nothing twice: fourteen sales, each as it was made.
    expect(
      after.sales.map((sale) => [sale.number, sale.total.toString()]).sort(),
    ).toEqual(made.map((sale) => [sale.number, sale.total]).sort());
    expect(after.sales.map((sale) => sale.occurredAt.getTime())).toEqual(
      Array.from({ length: 14 }, (_, n) =>
        n % 2 === 0
          ? start + (n / 2) * 30 * 60_000
          : start + (((n - 1) / 2) * 30 + 10) * 60_000,
      ),
    );
    // Nothing silently wrong: the book says two more left than it held,
    // the sales that crossed nothing are marked, and one exception stands.
    expect(after.moved).toBe(-14_000n);
    expect(after.onHand).toBe(-2_000n);
    expect(after.exceptions).toBe(1);
    expect(
      after.sales.filter((sale) => sale.flags.includes("NEGATIVE_STOCK")),
    ).toHaveLength(2);
    // Both phones now show what the server holds, and every sale as synced.
    for (const phone of [a, b]) {
      expect((await searchLocal(phone.db, "milo"))[0]?.onHand).toBe("-2000");
      expect(
        (await listSales(phone.db)).every((sale) => sale.sync === "synced"),
      ).toBe(true);
    }
  });

  it("can lose every answer and still make each sale once (S9, S10)", async () => {
    // The book holds two. Phone A, offline, sells three at 10:15.
    const { a, b, shop } = await twoPhones(2_000n);
    const sold = new Date(Date.now() - 3 * 60 * 60_000);
    const first = await sell(a, 3, sold);
    // Phone B, online, sells one a little later.
    await sell(b, 1, new Date(sold.getTime() + 5 * 60_000));
    await syncNow(b.db, b.api);
    expect((await book(shop)).onHand).toBe(1_000n);

    // A reconnects; the answer is lost, so it pushes again (S10).
    const flaky = losingAnswers(a.api);
    expect(await syncNow(a.db, flaky.api)).toMatchObject({ waiting: 1 });
    const once = await book(shop);
    expect(await syncNow(a.db, flaky.api)).toMatchObject({ waiting: 0 });
    const twice = await book(shop);

    // The second push changed nothing on the server.
    expect(twice).toEqual(once);
    expect(twice.onHand).toBe(-2_000n);
    expect(twice.exceptions).toBe(1);
    const sale = twice.sales.find((row) => row.number === first.number);
    expect(sale).toMatchObject({ flags: ["NEGATIVE_STOCK"], total: 13_500n });
    // It happened when the phone says it did, not when the server heard.
    expect(sale?.occurredAt).toEqual(sold);
    expect((await listSales(a.db))[0]?.sync).toBe("synced");
  });
});
