import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import {
  addCustomer,
  searchCustomers,
} from "../../../../mobile/src/lib/customers";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { testDb } from "../../../../mobile/test/node-db";
import { newPhone } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The phone's own customer code on Node's SQLite against the real API over
 * HTTP (build plan 3.2): only the screen is missing.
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

describe("two phones adding customers with no network", () => {
  it("end up with one customer for a number they both added, under the same id", async () => {
    const shop = await createDemoShop(opsDb);
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    const [first, second] = [await testDb(), await testDb()];
    const number = newPhone();

    // Both add Ama while offline, each under an id of its own.
    const onFirst = await addCustomer(first, {
      name: "Ama Mensah",
      phone: number,
    });
    const onSecond = await addCustomer(second, {
      name: "Ama M.",
      phone: number,
    });
    const kofi = await addCustomer(second, {
      name: "Kofi Boateng",
      phone: newPhone(),
    });
    expect(onFirst.id).not.toBe(onSecond.id);
    expect(await searchCustomers(first, "ama")).toHaveLength(1);

    // The first to reach the server names the customer; the second is told.
    expect(await syncNow(first, api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    expect(await syncNow(second, api)).toMatchObject({
      error: null,
      waiting: 0,
    });
    await syncNow(first, api);

    const held = async (db: typeof first) =>
      (await searchCustomers(db, "")).map((row) => [row.id, row.name]);
    const expected = [
      [onFirst.id, "Ama Mensah"],
      [kofi.id, "Kofi Boateng"],
    ];
    expect(await held(first)).toEqual(expected);
    expect(await held(second)).toEqual(expected);
    expect(
      await opsDb.customer.count({ where: { businessId: shop.businessId } }),
    ).toBe(2);
  });
});
