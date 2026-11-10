import type { PayView } from "@omari/core";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import {
  checkPayment,
  createDigitalSale,
} from "../../../../mobile/src/lib/digital";
import { listSales, listVariants } from "../../../../mobile/src/lib/sales";
import { syncNow } from "../../../../mobile/src/lib/sync";
import { testDb } from "../../../../mobile/test/node-db";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { signedEvent } from "./infra/memory-provider";

/*
 * The walking skeleton's digital path (build plan 0.8): the phone's own
 * code makes the sale, the customer pays through the payment page's API,
 * the provider confirms with a signed event over HTTP, and the phone hears
 * Paid from the server. Only the native shell and the page's HTML are
 * missing.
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

const json = { "Content-Type": "application/json" };

describe("a phone taking a mobile money payment", () => {
  it("shows Paid only after the provider's signed event, and stock moves once", async () => {
    const shop = await createDemoShop(opsDb, { name: "Adwoa's Provisions" });
    const phone = await testDb();
    const api = createApi({
      appVersion: "0.1.0",
      baseUrl,
      token: shop.deviceToken,
    });
    await syncNow(phone, api);
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");

    // The cashier picks QR: the sale exists on the server, unpaid.
    const sale = await createDigitalSale(phone, api, "K7", [
      { quantity: "2000", variantId: milo.id },
    ]);
    expect(await checkPayment(phone, api, sale.id)).toBe("PAYABLE");

    // The customer scans, sees who they are paying, and enters a number.
    const page = `${baseUrl}/v1/pay/${sale.payToken ?? ""}`;
    const shown = (await (await fetch(page)).json()) as PayView;
    expect(shown).toEqual({
      amount: "9000",
      business: "Adwoa's Provisions",
      number: sale.number,
      state: "PAYABLE",
    });
    const started = await fetch(`${page}/attempts`, {
      body: JSON.stringify({ msisdn: "024 123 4567", network: "MTN" }),
      headers: json,
      method: "POST",
    });
    expect(started.status).toBe(202);
    // A prompt is out. The cashier's phone must not say Paid yet.
    expect(await checkPayment(phone, api, sale.id)).toBe("WAITING");

    // The customer approves, and the provider tells the server.
    const { requestReference } = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        select: { requestReference: true },
      }),
    );
    const event = signedEvent(process.env.MEMORY_PROVIDER_SECRET ?? "", {
      amount: 9000n,
      kind: "charge.success",
      reference: requestReference,
    });
    const delivered = await fetch(`${baseUrl}/v1/webhooks/memory`, {
      body: event.body,
      headers: { ...json, "X-Omari-Signature": event.signature },
      method: "POST",
    });
    expect(delivered.status).toBe(200);

    expect(await checkPayment(phone, api, sale.id)).toBe("PAID");
    expect(await listSales(phone)).toMatchObject([
      { number: sale.number, payState: "PAID" },
    ]);
    // The next sync brings the stock the server deducted.
    await syncNow(phone, api);
    expect((await listVariants(phone))[0]?.onHand).toBe("18000");
  });

  it("cannot start a digital sale in airplane mode, and keeps nothing", async () => {
    const shop = await createDemoShop(opsDb);
    const phone = await testDb();
    await syncNow(
      phone,
      createApi({ appVersion: "0.1.0", baseUrl, token: shop.deviceToken }),
    );
    const [milo] = await listVariants(phone);
    if (!milo) throw new Error("no product pulled");
    const airplane = createApi({
      appVersion: "0.1.0",
      baseUrl: "http://127.0.0.1:9",
      timeoutMs: 500,
      token: shop.deviceToken,
    });

    await expect(
      createDigitalSale(phone, airplane, "K7", [
        { quantity: "1000", variantId: milo.id },
      ]),
    ).rejects.toMatchObject({ code: "OFFLINE" });
    expect(await listSales(phone)).toEqual([]);
  });
});
