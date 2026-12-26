import { NO_PHONE_TAX, type PullPage, type SyncOpResult } from "@omari/core";
import { describe, expect, it, vi } from "vitest";

import { testDb } from "../../test/node-db";
import { type Api, ApiError } from "./api";
import { addCustomer, searchCustomers } from "./customers";
import { searchLocal } from "./catalogue-local";
import {
  addItem,
  completeSale,
  emptyDraft,
  readDraft,
  sellingStopped,
  writeDraft,
  readCounter,
  readTax,
} from "./counter";
import {
  attentionSales,
  listSales,
  listVariants,
  queuedOps,
  recordCashSale,
  unsyncedTooLong,
} from "./sales";
import {
  forgetBranch,
  pullChanges,
  pushQueue,
  readShop,
  receiptsUnsent,
  syncNow,
} from "./sync";

const MILO = "01900000-0000-7000-8000-000000000001";
const at = new Date("2026-11-10T09:30:00.000Z");
const offline = () => Promise.reject(new ApiError(0, "OFFLINE", "No internet"));

async function shopWithSales(count: number) {
  const db = await testDb();
  await db.run(
    "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000')",
    [MILO],
  );
  for (let i = 0; i < count; i++)
    await recordCashSale(db, "K7", [{ variantId: MILO, quantity: "1000" }], at);
  return db;
}

/** An API that answers each pushed operation with the given status. */
function serverAnswering(
  answer: (opId: string, index: number) => Omit<SyncOpResult, "opId">,
) {
  const request = vi.fn<Api["request"]>((_method, _path, body) => {
    const { ops } = body as { ops: { opId: string }[] };
    return Promise.resolve({
      results: ops.map((op, i) => ({ opId: op.opId, ...answer(op.opId, i) })),
    });
  });
  return { api: { request }, request };
}

describe("pushQueue", () => {
  it("sends the queue in order and clears what the server applied", async () => {
    const db = await shopWithSales(2);
    const { api, request } = serverAnswering(() => ({ status: "APPLIED" }));
    expect(await pushQueue(db, api)).toBe(0);
    const [method, path, body] = request.mock.calls[0] ?? [];
    expect([method, path]).toEqual(["POST", "/sync/push"]);
    expect(
      (body as { ops: { seq: number }[] }).ops.map((op) => op.seq),
    ).toEqual([1, 2]);
    expect(await queuedOps(db)).toEqual([]);
    expect((await listSales(db)).map((sale) => sale.sync)).toEqual([
      "synced",
      "synced",
    ]);
  });

  it("remembers that a receipt was not texted for want of credits, until one is", async () => {
    const db = await shopWithSales(1);
    expect(await receiptsUnsent(db)).toBe(false);
    await pushQueue(
      db,
      serverAnswering(() => ({ receiptSms: "NO_CREDITS", status: "APPLIED" }))
        .api,
    );
    expect(await receiptsUnsent(db)).toBe(true);
    // A sale with no receipt due changes nothing.
    await recordCashSale(db, "K7", [{ variantId: MILO, quantity: "1000" }], at);
    await pushQueue(db, serverAnswering(() => ({ status: "APPLIED" })).api);
    expect(await receiptsUnsent(db)).toBe(true);
    await recordCashSale(db, "K7", [{ variantId: MILO, quantity: "1000" }], at);
    await pushQueue(
      db,
      serverAnswering(() => ({ receiptSms: "QUEUED", status: "APPLIED" })).api,
    );
    expect(await receiptsUnsent(db)).toBe(false);
  });

  it("keeps everything while offline: an accepted sale is never lost", async () => {
    const db = await shopWithSales(2);
    await expect(pushQueue(db, { request: offline })).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(await queuedOps(db)).toHaveLength(2);
    expect((await listSales(db)).every((sale) => sale.sync === "waiting")).toBe(
      true,
    );
  });

  it("treats DUPLICATE as done: the server already has it", async () => {
    const db = await shopWithSales(1);
    const { api } = serverAnswering(() => ({ status: "DUPLICATE" }));
    await pushQueue(db, api);
    expect(await queuedOps(db)).toEqual([]);
    expect((await listSales(db))[0]?.sync).toBe("synced");
  });

  it("marks a rejected sale for a person to look at, and still clears the rest", async () => {
    const db = await shopWithSales(2);
    const { api } = serverAnswering((_id, i) =>
      i === 0
        ? { code: "AMOUNT_MISMATCH", status: "REJECTED" }
        : { status: "APPLIED" },
    );
    await pushQueue(db, api);
    expect(await queuedOps(db)).toEqual([]);
    const sales = await listSales(db);
    expect(sales.find((sale) => sale.number === "K7-000001")).toMatchObject({
      rejectCode: "AMOUNT_MISMATCH",
      sync: "rejected",
    });
    expect(sales.find((sale) => sale.number === "K7-000002")?.sync).toBe(
      "synced",
    );
  });

  it("keeps an operation the server gave no answer for", async () => {
    const db = await shopWithSales(2);
    // Answers for the first sale only, however often it is asked.
    const api: Api = {
      request: (_method, _path, body) => {
        const { ops } = body as { ops: { opId: string; seq: number }[] };
        return Promise.resolve({
          results: ops
            .filter((op) => op.seq === 1)
            .map((op) => ({ opId: op.opId, status: "APPLIED" })),
        });
      },
    };
    expect(await pushQueue(db, api)).toBe(1);
    expect((await queuedOps(db)).map((op) => op.seq)).toEqual([2]);
  });

  it("sends at most 100 operations a request and comes back for the rest", async () => {
    const db = await shopWithSales(101);
    const { api, request } = serverAnswering(() => ({ status: "APPLIED" }));
    expect(await pushQueue(db, api)).toBe(0);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("makes no request when nothing is waiting", async () => {
    const db = await shopWithSales(0);
    const { api, request } = serverAnswering(() => ({ status: "APPLIED" }));
    await pushQueue(db, api);
    expect(request).not.toHaveBeenCalled();
  });
});

const PRODUCT = "01900000-0000-7000-8000-0000000000b1";
const RICE = "01900000-0000-7000-8000-000000000002";
const ME = "01900000-0000-7000-8000-00000000000a";
const unitOf = (variantId: string, change: object = {}) => ({
  barcode: null,
  factor: "1000",
  id: variantId,
  name: "piece",
  price: "4700",
  status: "ACTIVE",
  variantId,
  ...change,
});

/** A page as the server sends it, holding whatever changed. */
const page = (
  changes: Partial<PullPage["changes"]>,
  rest: Partial<PullPage> = {},
): PullPage => ({
  access: { costs: false, customers: true },
  branch: { name: "Main shop" },
  business: { name: "Adwoa's Provisions" },
  changes: {
    categories: [],
    customers: [],
    products: [],
    stock: [],
    units: [],
    variants: [],
    ...changes,
  },
  cursor: "c1",
  device: { code: "K7" },
  me: ME,
  more: false,
  reset: false,
  settings: {
    discountLimitBp: 500,
    offlineWindowDays: 7,
    providerPaused: false,
    stockTools: false,
    subscriptionSuspended: false,
    tax: NO_PHONE_TAX,
  },
  staff: [],
  ...rest,
});

/** Milo as the server sends it: its product, its variant, a unit and its stock. */
const milo = (change: { onHand?: string; price?: string } = {}) => ({
  products: [
    {
      categoryId: null,
      id: PRODUCT,
      imageUrl: null,
      kind: "STOCKED" as const,
      name: "Milo 400g",
      status: "ACTIVE" as const,
      taxCategoryId: null,
    },
  ],
  stock: [
    { onHand: change.onHand ?? "15000", reorderAt: null, variantId: MILO },
  ],
  units: [
    unitOf(MILO, { price: change.price ?? "4700" }),
  ] as PullPage["changes"]["units"],
  variants: [
    {
      baseUnit: "piece",
      id: MILO,
      name: null,
      productId: PRODUCT,
      status: "ACTIVE" as const,
    },
  ],
});

describe("pullChanges", () => {
  it("keeps the tax the business charges and what each product is taxed under", async () => {
    const db = await shopWithSales(0);
    const tax = {
      categories: [
        {
          id: "01900000-0000-7000-8000-000000000081",
          isDefault: true,
          rules: [
            {
              effectiveFrom: "2026-01-01",
              effectiveTo: null,
              id: "01900000-0000-7000-8000-000000000071",
              name: "VAT",
              rateBp: 1500,
            },
          ],
        },
        {
          id: "01900000-0000-7000-8000-000000000082",
          isDefault: false,
          rules: [],
        },
      ],
      enabled: true,
      inclusive: false,
    };
    const stocked = milo();
    const exempt = {
      ...stocked,
      products: stocked.products.map((product) => ({
        ...product,
        taxCategoryId: "01900000-0000-7000-8000-000000000082",
      })),
    };
    expect(await readTax(db)).toEqual(NO_PHONE_TAX);
    await pullChanges(db, {
      request: () =>
        Promise.resolve(
          page(exempt, {
            settings: {
              discountLimitBp: 500,
              offlineWindowDays: 7,
              providerPaused: false,
              stockTools: false,
              subscriptionSuspended: false,
              tax,
            },
          }),
        ),
    });
    expect(await readTax(db)).toEqual(tax);
    const [found] = await searchLocal(db, "milo");
    expect(found?.taxCategoryId).toBe("01900000-0000-7000-8000-000000000082");
  });

  it("stores the shop and what it sells, replacing what the phone held", async () => {
    const db = await shopWithSales(0);
    const request = vi.fn<Api["request"]>(() => Promise.resolve(page(milo())));
    await pullChanges(db, { request });
    expect(await readShop(db)).toEqual({
      branch: "Main shop",
      business: "Adwoa's Provisions",
      deviceCode: "K7",
    });
    expect(await listVariants(db)).toEqual([
      { id: MILO, name: "Milo 400g", onHand: "15000", price: "4700" },
    ]);
    // It asks with what it still holds, and next time with the cursor it kept.
    expect(request.mock.calls[0]?.[1]).toBe("/sync/pull?queued=0");
    await pullChanges(db, { request });
    expect(request.mock.calls[1]?.[1]).toBe("/sync/pull?cursor=c1&queued=0");
  });

  it("follows the pages to the end, and carries on from the last page it kept", async () => {
    const db = await shopWithSales(0);
    const second = {
      products: [{ ...milo().products[0], id: RICE, name: "Rice 5kg" }],
      units: [unitOf(RICE, { price: "12050" })],
      variants: [{ ...milo().variants[0], id: RICE, productId: RICE }],
    } as Partial<PullPage["changes"]>;
    let fail = true;
    const request = vi.fn<Api["request"]>((_method, path) => {
      if (!path.includes("cursor="))
        return Promise.resolve(page(milo(), { cursor: "p1", more: true }));
      // The network drops on the second page, once.
      if (fail) {
        fail = false;
        return offline();
      }
      return Promise.resolve(page(second, { cursor: "p2" }));
    });

    await expect(pullChanges(db, { request })).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(await listVariants(db)).toHaveLength(1);
    await pullChanges(db, { request });

    expect(request.mock.calls.map((call) => call[1])).toEqual([
      "/sync/pull?queued=0",
      "/sync/pull?cursor=p1&queued=0",
      "/sync/pull?cursor=p1&queued=0",
    ]);
    expect((await listVariants(db)).map((row) => row.name)).toEqual([
      "Milo 400g",
      "Rice 5kg",
    ]);
  });

  it("stops selling what was archived, and prices by the smallest unit in use", async () => {
    const db = await shopWithSales(0);
    const pages = [
      page({
        ...milo(),
        units: [
          unitOf(MILO, { price: "4700" }),
          unitOf(MILO, {
            factor: "24000",
            id: RICE,
            name: "carton",
            price: "105000",
          }),
        ] as PullPage["changes"]["units"],
      }),
      // The piece is archived: the carton is what is left to sell it by.
      page({
        units: [
          unitOf(MILO, { status: "ARCHIVED" }),
        ] as PullPage["changes"]["units"],
      }),
      page({
        products: [
          { ...milo().products[0], status: "ARCHIVED" as const },
        ] as PullPage["changes"]["products"],
      }),
    ];
    const request = vi.fn<Api["request"]>(() => Promise.resolve(pages.shift()));
    await pullChanges(db, { request });
    expect((await listVariants(db))[0]?.price).toBe("4700");
    await pullChanges(db, { request });
    expect((await listVariants(db))[0]?.price).toBe("105000");
    await pullChanges(db, { request });
    expect(await listVariants(db)).toEqual([]);
  });

  it("keeps cost only when the server sends it, and drops it on a fresh start without", async () => {
    const db = await shopWithSales(0);
    const cost = () =>
      db.get<{ average_cost: null | string }>(
        "SELECT average_cost FROM variants WHERE id = ?",
        [MILO],
      );
    const withCost = {
      ...milo(),
      stock: [
        {
          averageCost: "416667",
          onHand: "15000",
          reorderAt: null,
          variantId: MILO,
        },
      ],
    };
    await pullChanges(db, {
      request: () =>
        Promise.resolve(
          page(withCost, { access: { costs: true, customers: true } }),
        ),
    });
    expect((await cost())?.average_cost).toBe("416667");

    // A Cashier signs in on the phone: the server starts it over, with no cost.
    await pullChanges(db, {
      request: () => Promise.resolve(page(milo(), { reset: true })),
    });
    expect((await cost())?.average_cost).toBeNull();
  });

  it("forgets a category the server removed", async () => {
    const db = await shopWithSales(0);
    const category = {
      deleted: false,
      id: PRODUCT,
      name: "Drinks",
      position: 1,
    };
    const names = () => db.all<{ name: string }>("SELECT name FROM categories");
    await pullChanges(db, {
      request: () => Promise.resolve(page({ categories: [category] })),
    });
    expect(await names()).toEqual([{ name: "Drinks" }]);
    await pullChanges(db, {
      request: () =>
        Promise.resolve(page({ categories: [{ ...category, deleted: true }] })),
    });
    expect(await names()).toEqual([]);
  });

  it("keeps the server's customers, and lets its customer for a number replace this phone's", async () => {
    const db = await shopWithSales(0);
    const mine = await addCustomer(db, { name: "Ama", phone: "0241234567" });
    const theirs = { id: RICE, name: "Ama Mensah", phone: "+233241234567" };
    await pullChanges(db, {
      request: () =>
        Promise.resolve(page({ customers: [{ ...theirs, deleted: false }] })),
    });
    expect(await searchCustomers(db, "")).toEqual([theirs]);
    expect(mine.id).not.toBe(RICE);
    // She asks the shop to forget her: she leaves this phone too.
    await pullChanges(db, {
      request: () =>
        Promise.resolve(
          page({
            customers: [
              {
                deleted: true,
                id: RICE,
                name: "Customer removed",
                phone: "gone-1",
              },
            ],
          }),
        ),
    });
    expect(await searchCustomers(db, "")).toEqual([]);

    // A Stock keeper signs in: the customers go, but one still queued stays.
    const queued = await addCustomer(db, { name: "Kofi", phone: "0559876543" });
    await pullChanges(db, {
      request: () =>
        Promise.resolve(
          page({}, { access: { costs: false, customers: false }, reset: true }),
        ),
    });
    expect((await searchCustomers(db, "")).map((row) => row.id)).toEqual([
      queued.id,
    ]);
  });

  it("hears that a customer it added was merged, and renames its own", async () => {
    const db = await shopWithSales(0);
    const ama = await addCustomer(db, { name: "Ama", phone: "0241234567" });
    const request = vi.fn<Api["request"]>((_method, _path, body) => {
      const { ops } = body as { ops: { opId: string }[] };
      return Promise.resolve({
        results: ops.map((op) => ({
          mergedInto: RICE,
          opId: op.opId,
          status: "APPLIED",
        })),
      });
    });
    expect(await pushQueue(db, { request })).toBe(0);
    expect(await searchCustomers(db, "")).toEqual([{ ...ama, id: RICE }]);
  });

  it("ignores an answer that is not a page, and starts over when its cursor is refused", async () => {
    const db = await shopWithSales(0);
    await expect(
      pullChanges(db, { request: () => Promise.resolve({ changes: "no" }) }),
    ).rejects.toThrow();
    expect(await listVariants(db)).toHaveLength(1);

    await pullChanges(db, { request: () => Promise.resolve(page(milo())) });
    const request = vi.fn<Api["request"]>((_method, path) =>
      path.includes("cursor=")
        ? Promise.reject(
            new ApiError(400, "VALIDATION_FAILED", "not a pull cursor"),
          )
        : Promise.resolve(page(milo())),
    );
    await expect(pullChanges(db, { request })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await pullChanges(db, { request });
    expect(request.mock.calls.at(-1)?.[1]).toBe("/sync/pull?queued=0");
  });

  it("tells the server how much it still holds", async () => {
    const db = await shopWithSales(2);
    const request = vi.fn<Api["request"]>(() => Promise.resolve(page({})));
    await pullChanges(db, { request });
    expect(request.mock.calls[0]?.[1]).toBe(
      `/sync/pull?queued=2&oldest=${encodeURIComponent(at.toISOString())}`,
    );
  });
});

describe("syncNow", () => {
  it("pushes before it pulls, so the pulled stock already counts this phone's sales", async () => {
    const db = await shopWithSales(1);
    const calls: string[] = [];
    const api: Api = {
      request: (_method, path, body) => {
        calls.push(path.split("?")[0] ?? "");
        if (path === "/sync/push") {
          const { ops } = body as { ops: { opId: string }[] };
          return Promise.resolve({
            results: ops.map((op) => ({ opId: op.opId, status: "APPLIED" })),
          });
        }
        return Promise.resolve(page(milo({ onHand: "19000", price: "4500" })));
      },
    };
    expect(await syncNow(db, api)).toEqual({
      error: null,
      ready: true,
      waiting: 0,
    });
    expect(calls).toEqual(["/sync/push", "/sync/pull"]);
    expect((await listVariants(db))[0]?.onHand).toBe("19000");
  });

  it("keeps a held sale as held, with why, and stops asking the server about it", async () => {
    const db = await shopWithSales(1);
    const { api } = serverAnswering(() => ({
      code: "FORBIDDEN",
      status: "HELD",
    }));
    expect(await pushQueue(db, api)).toBe(0);
    expect(await listSales(db)).toMatchObject([
      { rejectCode: "FORBIDDEN", sync: "held" },
    ]);
    expect((await attentionSales(db)).map((sale) => sale.sync)).toEqual([
      "held",
    ]);
  });

  it("forgets the business once revoked, but only after handing over all it held", async () => {
    const revoked = () =>
      Promise.reject(new ApiError(403, "DEVICE_REVOKED", "Revoked"));
    // The push cannot get through: nothing is wiped while a sale waits.
    const stuck = await shopWithSales(2);
    expect(await syncNow(stuck, { request: revoked })).toMatchObject({
      error: "DEVICE_REVOKED",
      waiting: 2,
    });
    expect(await listSales(stuck)).toHaveLength(2);

    // The server takes the sales to hold them, then refuses the pull.
    const db = await shopWithSales(2);
    const api: Api = {
      request: (_method, path, body) =>
        path === "/sync/push"
          ? Promise.resolve({
              results: (body as { ops: { opId: string }[] }).ops.map((op) => ({
                code: "DEVICE_REVOKED",
                opId: op.opId,
                status: "HELD",
              })),
            })
          : revoked(),
    };
    expect(await syncNow(db, api)).toMatchObject({
      error: "DEVICE_REVOKED",
      waiting: 0,
    });
    expect(await listSales(db)).toEqual([]);
    expect(await listVariants(db)).toEqual([]);
    expect(await readShop(db)).toBeNull();
    // A sale number this install used is never issued again.
    await db.run(
      "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000')",
      [MILO],
    );
    const next = await recordCashSale(
      db,
      "K7",
      [{ variantId: MILO, quantity: "1000" }],
      at,
    );
    expect(next.number).toBe("K7-000003");
  });

  it("stops selling past the offline window, keeps what it holds, and starts again after a sync", async () => {
    const db = await testDb();
    const DAY = 24 * 60 * 60_000;
    const api: Api = {
      request: (_method, path) =>
        Promise.resolve(
          path === "/sync/push"
            ? { results: [] }
            : page(milo(), {
                settings: {
                  discountLimitBp: 500,
                  offlineWindowDays: 3,
                  providerPaused: true,
                  stockTools: false,
                  subscriptionSuspended: true,
                  tax: NO_PHONE_TAX,
                },
              }),
        ),
    };
    await syncNow(db, api, at);
    const later = (ms: number) => new Date(at.getTime() + ms);
    // The same sync said mobile money is paused, and that this business's
    // plan is unpaid: the counter knows both.
    expect(await readCounter(db)).toMatchObject({
      momoPaused: true,
      suspended: true,
    });
    expect(await sellingStopped(db, later(3 * DAY))).toBe(false);
    expect(await sellingStopped(db, later(3 * DAY + 60_000))).toBe(true);

    const [item] = await searchLocal(db, "milo");
    if (!item) throw new Error("no Milo pulled");
    await writeDraft(db, addItem(emptyDraft(), item));
    const cash = [
      { amount: "4700", id: MILO, method: "CASH" as const, reference: null },
    ];
    await expect(completeSale(db, "K7", cash, later(4 * DAY))).rejects.toThrow(
      "OFFLINE_WINDOW_EXCEEDED",
    );
    // Nothing was sold, and the basket is still there.
    expect(await listSales(db)).toEqual([]);
    expect((await readDraft(db)).lines).toHaveLength(1);

    await syncNow(db, api, later(4 * DAY));
    expect(await sellingStopped(db, later(4 * DAY))).toBe(false);
    await completeSale(db, "K7", cash, later(4 * DAY));
    expect(await listSales(db)).toHaveLength(1);
  });

  it("says when sales have waited on the phone for more than a day", async () => {
    const db = await shopWithSales(1);
    const HOUR = 60 * 60_000;
    expect(await unsyncedTooLong(db, new Date(at.getTime() + 23 * HOUR))).toBe(
      false,
    );
    expect(await unsyncedTooLong(db, new Date(at.getTime() + 25 * HOUR))).toBe(
      true,
    );
    expect(await unsyncedTooLong(await testDb(), at)).toBe(false);
  });

  it("reports offline and how many sales wait, without throwing", async () => {
    const db = await shopWithSales(3);
    expect(await syncNow(db, { request: offline })).toEqual({
      error: "OFFLINE",
      ready: false,
      waiting: 3,
    });
  });
});

describe("changing branch", () => {
  it("shows nothing of the old branch's stock until the new one's has come, and keeps what was sold", async () => {
    const db = await shopWithSales(1);
    await db.run("INSERT INTO meta (key, value) VALUES ('pull_cursor', 'c1')");
    await db.run("INSERT INTO meta (key, value) VALUES ('pulled_once', '1')");
    await forgetBranch(db);
    expect(await db.get("SELECT on_hand FROM variants")).toEqual({
      on_hand: "0",
    });
    expect(
      await db.all(
        "SELECT key FROM meta WHERE key IN ('pull_cursor', 'pulled_once')",
      ),
    ).toEqual([]);
    expect(await listSales(db)).toHaveLength(1);
    expect(await queuedOps(db, 10)).toHaveLength(1);
  });
});
