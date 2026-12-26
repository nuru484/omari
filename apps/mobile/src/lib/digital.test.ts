import { checkSaleRecord, zDigitalSale } from "@omari/core";
import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import { type Api, ApiError } from "./api";
import type { Db } from "./db/db";
import { checkPayment, createDigitalSale } from "./digital";
import { countQueued, listSales, recordCashSale } from "./sales";

const MILO = "01900000-0000-7000-8000-000000000001";
const TOKEN = "0123456789abcdefghijkl";
const at = new Date("2026-11-10T09:30:00.000Z");
const basket = [{ variantId: MILO, quantity: "2000" }];

async function shopDb(): Promise<Db> {
  const db = await testDb();
  await db.run(
    "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000')",
    [MILO],
  );
  return db;
}

/** An API that records what it was sent and answers from a script. */
function fakeApi(answer: (path: string) => unknown) {
  const calls: { body: unknown; method: string; path: string }[] = [];
  const api: Api = {
    // An async function turns a throwing script into a rejected call.
    async request(method, path, body) {
      calls.push({ body, method, path });
      return answer(path);
    },
  };
  return { api, calls };
}

const created = () => ({
  expiresAt: "2026-11-10T09:45:00.000Z",
  payToken: TOKEN,
  saleId: "ignored",
});

describe("createDigitalSale", () => {
  it("sends the sale with one QR tender, then keeps it with its pay token and no queued operation", async () => {
    const db = await shopDb();
    const { api, calls } = fakeApi(created);

    const sale = await createDigitalSale(db, api, "K7", basket, at);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/sales/digital" });
    const sent = zDigitalSale.parse(calls[0]?.body);
    expect(checkSaleRecord(sent)).toBeNull();
    expect(sent).toMatchObject({ number: "K7-000001", total: 9000n });
    expect(sale).toMatchObject({
      id: sent.saleId,
      number: "K7-000001",
      payState: "PAYABLE",
      payToken: TOKEN,
      sync: "synced",
      total: "9000",
    });
    expect(await listSales(db)).toMatchObject([{ id: sale.id, total: "9000" }]);
    expect(await countQueued(db)).toBe(0);
  });

  it("shares one sale counter with cash sales", async () => {
    const db = await shopDb();
    await recordCashSale(db, "K7", basket, at);
    const sale = await createDigitalSale(
      db,
      fakeApi(created).api,
      "K7",
      basket,
      at,
    );
    expect(sale.number).toBe("K7-000002");
  });

  it("keeps nothing when the server cannot be reached or refuses", async () => {
    const db = await shopDb();
    const offline = fakeApi(() => {
      throw new ApiError(0, "OFFLINE", "No internet.");
    });
    await expect(
      createDigitalSale(db, offline.api, "K7", basket, at),
    ).rejects.toMatchObject({ code: "OFFLINE" });
    const old = fakeApi(() => {
      throw new ApiError(426, "APP_VERSION_TOO_OLD", "Update Omari.");
    });
    await expect(
      createDigitalSale(db, old.api, "K7", basket, at),
    ).rejects.toMatchObject({ code: "APP_VERSION_TOO_OLD" });
    expect(await listSales(db)).toEqual([]);
  });
});

describe("checkPayment", () => {
  it("asks the server where the payment stands and remembers the answer", async () => {
    const db = await shopDb();
    let state = "WAITING";
    const { api, calls } = fakeApi((path) =>
      path === "/sales/digital" ? created() : { state },
    );
    const sale = await createDigitalSale(db, api, "K7", basket, at);

    expect(await checkPayment(db, api, sale.id)).toBe("WAITING");
    state = "PAID";
    expect(await checkPayment(db, api, sale.id)).toBe("PAID");

    expect(calls.at(-1)).toMatchObject({
      method: "GET",
      path: `/sales/${sale.id}/payment`,
    });
    expect(await listSales(db)).toMatchObject([{ payState: "PAID" }]);
  });

  it("keeps what it last heard when the network drops mid-wait, and shows Paid only once the server says so", async () => {
    const db = await shopDb();
    let network: "down" | "up" = "up";
    let state = "WAITING";
    const { api } = fakeApi((path) => {
      if (path === "/sales/digital") return created();
      if (network === "down") throw new ApiError(0, "OFFLINE", "No internet.");
      return { state };
    });
    const sale = await createDigitalSale(db, api, "K7", basket, at);
    expect(await checkPayment(db, api, sale.id)).toBe("WAITING");

    // The customer approves while the cashier's phone has no network.
    network = "down";
    state = "PAID";
    await expect(checkPayment(db, api, sale.id)).rejects.toMatchObject({
      code: "OFFLINE",
    });
    // Nothing was heard, so nothing changed: not Paid, and not lost.
    expect(await listSales(db)).toMatchObject([{ payState: "WAITING" }]);

    network = "up";
    expect(await checkPayment(db, api, sale.id)).toBe("PAID");
    expect(await listSales(db)).toMatchObject([{ payState: "PAID" }]);
  });

  it("never takes Paid from anything but the server's own word", async () => {
    const db = await shopDb();
    const { api } = fakeApi((path) =>
      path === "/sales/digital" ? created() : { state: "paid?" },
    );
    const sale = await createDigitalSale(db, api, "K7", basket, at);
    await expect(checkPayment(db, api, sale.id)).rejects.toThrow();
    expect(await listSales(db)).toMatchObject([{ payState: "PAYABLE" }]);
  });
});
