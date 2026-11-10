import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import {
  listSales,
  listVariants,
  recordCashSale,
} from "../../../../mobile/src/lib/sales";
import { readShop, syncNow } from "../../../../mobile/src/lib/sync";
import { testDb } from "../../../../mobile/test/node-db";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The walking skeleton's first path (build plan 0.8), with the phone's own
 * code on Node's SQLite talking to the real API over HTTP: only the native
 * shell is missing.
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
  await opsDb.$disconnect();
});

describe("a phone selling for cash", () => {
  it("pulls its shop, sells offline, and the server has each sale once after it reconnects", async () => {
    const shop = await createDemoShop(opsDb, { name: "Adwoa's Provisions" });
    const phone = await testDb();
    const online = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    // Nothing listens here: the phone is in airplane mode.
    const airplane = createApi({
      appVersion: "0.1.0",
      baseUrl: "http://127.0.0.1:9",
      timeoutMs: 500,
      token: shop.deviceToken,
    });

    expect(await syncNow(phone, online)).toMatchObject({
      error: null,
      waiting: 0,
    });
    expect(await readShop(phone)).toEqual({
      branch: "Main shop",
      business: "Adwoa's Provisions",
      deviceCode: "K7",
    });
    const [milo] = await listVariants(phone);
    expect(milo).toMatchObject({
      name: "Milo 400g",
      onHand: "20000",
      price: "4500",
    });
    if (!milo) throw new Error("no product pulled");

    // Two sales with no connection: both complete on the phone at once.
    const basket = [{ quantity: "2000", variantId: milo.id }];
    const first = await recordCashSale(phone, "K7", basket);
    const second = await recordCashSale(phone, "K7", basket);
    expect(await syncNow(phone, airplane)).toMatchObject({
      error: "OFFLINE",
      waiting: 2,
    });
    expect((await listVariants(phone))[0]?.onHand).toBe("16000");
    expect((await listSales(phone)).map((sale) => sale.sync)).toEqual([
      "waiting",
      "waiting",
    ]);
    await withTenant(shop.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(0);
    });

    // Back online: the queue empties and the phone shows the server's stock.
    expect(await syncNow(phone, online)).toMatchObject({
      error: null,
      waiting: 0,
    });
    expect((await listSales(phone)).map((sale) => sale.sync)).toEqual([
      "synced",
      "synced",
    ]);
    expect((await listVariants(phone))[0]?.onHand).toBe("16000");

    await withTenant(shop.businessId, async (tx) => {
      const sales = await tx.sale.findMany({ orderBy: { number: "asc" } });
      expect(sales.map((sale) => [sale.id, sale.number, sale.total])).toEqual([
        [first.id, "K7-000001", 9000n],
        [second.id, "K7-000002", 9000n],
      ]);
      const position = await tx.stockPosition.findFirstOrThrow();
      expect(position.onHand).toBe(16_000n);
      expect(await tx.stockMovement.count({ where: { type: "SALE" } })).toBe(2);
    });

    // Syncing again sends nothing and changes nothing.
    expect(await syncNow(phone, online)).toMatchObject({
      error: null,
      waiting: 0,
    });
    await withTenant(shop.businessId, async (tx) => {
      expect(await tx.sale.count()).toBe(2);
    });
  });

  it("a revoked phone hands its sales over to be held, and says why it stopped", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = await testDb();
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    await syncNow(phone, api);
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");
    await recordCashSale(phone, "K7", [
      { quantity: "1000", variantId: milo.id },
    ]);
    await opsDb.device.updateMany({
      data: { status: "REVOKED" },
      where: { id: shop.deviceId },
    });
    // The sale left the phone: the server holds it for a manager (S21).
    expect(await syncNow(phone, api)).toMatchObject({
      error: "DEVICE_REVOKED",
      waiting: 0,
    });
    // Having handed everything over, the phone keeps none of the business.
    expect(await listSales(phone)).toEqual([]);
    expect(await listVariants(phone)).toEqual([]);
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.syncOp.findMany({ select: { code: true, status: true } }),
      ),
    ).toEqual([{ code: "DEVICE_REVOKED", status: "HELD" }]);
    const position = await withTenant(shop.businessId, (tx) =>
      tx.stockPosition.findFirstOrThrow({
        where: { variantId: shop.variantId },
      }),
    );
    expect(position.onHand).toBe(20_000n);
  });
});
