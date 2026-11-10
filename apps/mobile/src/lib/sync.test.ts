import type { SyncOpResult } from "@omari/core";
import { describe, expect, it, vi } from "vitest";

import { testDb } from "../../test/node-db";
import { type Api, ApiError } from "./api";
import { listSales, listVariants, queuedOps, recordCashSale } from "./sales";
import { pullCatalogue, pushQueue, readShop, syncNow } from "./sync";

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

const page = (variants: unknown[], next: string | null = null) => ({
  business: { name: "Adwoa's Provisions" },
  branch: { name: "Main shop" },
  device: { code: "K7" },
  me: "01900000-0000-7000-8000-00000000000a",
  staff: [],
  variants,
  next,
});

describe("pullCatalogue", () => {
  it("stores the shop and what it sells, replacing prices and stock", async () => {
    const db = await shopWithSales(0);
    const api: Api = {
      request: () =>
        Promise.resolve(
          page([
            { id: MILO, name: "Milo 400g", onHand: "15000", price: "4700" },
          ]),
        ),
    };
    await pullCatalogue(db, api);
    expect(await readShop(db)).toEqual({
      branch: "Main shop",
      business: "Adwoa's Provisions",
      deviceCode: "K7",
    });
    expect(await listVariants(db)).toEqual([
      { id: MILO, name: "Milo 400g", onHand: "15000", price: "4700" },
    ]);
  });

  it("follows the pages to the end", async () => {
    const db = await shopWithSales(0);
    const second = "01900000-0000-7000-8000-000000000002";
    const request = vi.fn<Api["request"]>((_method, path) =>
      Promise.resolve(
        path.includes("after=")
          ? page([
              { id: second, name: "Rice 5kg", onHand: "0", price: "12050" },
            ])
          : page(
              [{ id: MILO, name: "Milo 400g", onHand: "1000", price: "4500" }],
              MILO,
            ),
      ),
    );
    await pullCatalogue(db, { request });
    expect(request.mock.calls.map((call) => call[1])).toEqual([
      "/sync/pull",
      `/sync/pull?after=${MILO}`,
    ]);
    expect(await listVariants(db)).toHaveLength(2);
  });

  it("ignores an answer that is not the catalogue", async () => {
    const db = await shopWithSales(0);
    await expect(
      pullCatalogue(db, { request: () => Promise.resolve({ variants: "no" }) }),
    ).rejects.toThrow();
    expect(await listVariants(db)).toHaveLength(1);
  });
});

describe("syncNow", () => {
  it("pushes before it pulls, so the pulled stock already counts this phone's sales", async () => {
    const db = await shopWithSales(1);
    const calls: string[] = [];
    const api: Api = {
      request: (_method, path, body) => {
        calls.push(path);
        if (path === "/sync/push") {
          const { ops } = body as { ops: { opId: string }[] };
          return Promise.resolve({
            results: ops.map((op) => ({ opId: op.opId, status: "APPLIED" })),
          });
        }
        return Promise.resolve(
          page([
            { id: MILO, name: "Milo 400g", onHand: "19000", price: "4500" },
          ]),
        );
      },
    };
    expect(await syncNow(db, api)).toEqual({ error: null, waiting: 0 });
    expect(calls).toEqual(["/sync/push", "/sync/pull"]);
    expect((await listVariants(db))[0]?.onHand).toBe("19000");
  });

  it("reports offline and how many sales wait, without throwing", async () => {
    const db = await shopWithSales(3);
    expect(await syncNow(db, { request: offline })).toEqual({
      error: "OFFLINE",
      waiting: 3,
    });
  });
});
