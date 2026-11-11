import { type DigitalSaleRecordWire, newId } from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { alert } from "../../platform/logging";
import { mountRoutes } from "../../routes";
import { watch } from "./watch.usecase";

vi.mock("../../platform/logging", async (original) => ({
  ...(await original<typeof import("../../platform/logging")>()),
  alert: vi.fn(),
}));

/*
 * The monitors of design 13.2 that no use case raises by itself (build
 * plan 9.1): each is quiet for a shop where nothing is wrong, and alerts
 * once what it watches for is there. Every test shares one database that
 * is never emptied, so each watches its own shop.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const alerts = () => vi.mocked(alert).mock.calls.map(([message]) => message);

beforeEach(() => {
  vi.mocked(alert).mockClear();
});
afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

let counter = 0;
/** A sale waiting for mobile money, with a payment started from a number ending as scripted. */
async function payment(shop: DemoShop, ending = "07"): Promise<void> {
  counter++;
  const record: DigitalSaleRecordWire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "1000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "4500",
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(700_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: "4500", id: newId(), method: "QR", reference: null }],
    total: "4500",
  };
  const made = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(record)
    .expect(201);
  await request(app)
    .post(`/v1/pay/${(made.body as { payToken: string }).payToken}/attempts`)
    .set(
      "X-Forwarded-For",
      `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`,
    )
    .send({
      msisdn: `024${String(randomInt(100_000)).padStart(5, "0")}${ending}`,
      network: "MTN",
    })
    .expect(202);
}

describe("watch", () => {
  it("is quiet for a shop where nothing is wrong", async () => {
    const shop = await createDemoShop(opsDb);
    await payment(shop);

    expect(await watch(new Date(), shop)).toMatchObject({
      agedPayments: 0,
      failingNetworks: [],
      lateNotifications: 0,
      smsFailing: false,
      stalePhones: 0,
      waitingApplications: 0,
    });
    expect(
      alerts().filter((message) => !message.includes("signatures")),
    ).toEqual([]);
  });

  it("alerts for a payment nobody has answered in fifteen minutes", async () => {
    const shop = await createDemoShop(opsDb);
    await payment(shop);
    const now = Date.now();

    expect((await watch(new Date(now + 14 * MINUTE), shop)).agedPayments).toBe(
      0,
    );
    expect((await watch(new Date(now + 16 * MINUTE), shop)).agedPayments).toBe(
      1,
    );
    expect(alerts()).toContain("payments unanswered past 15 minutes");
  });

  it("alerts for a network on which more than one payment in ten fails at the provider", async () => {
    const shop = await createDemoShop(opsDb);
    // Refused by the provider at once: 2 of 10. A customer who declines is not the provider failing.
    for (const ending of ["01", "01", ..."0707070707070707".match(/../g)!])
      await payment(shop, ending);

    expect((await watch(new Date(), shop)).failingNetworks).toEqual(["MTN"]);
    expect(alerts()).toContain("provider failing on a network");
  });

  it("alerts when payments keep being found by asking, not by the provider's event", async () => {
    const shop = await createDemoShop(opsDb);
    for (let made = 0; made < 4; made++) await payment(shop);
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`
        UPDATE payment_attempt
        SET status = 'SUCCEEDED', confirmed_via = 'STATUS_QUERY', confirmed_at = now()`;
    });

    expect((await watch(new Date(), shop)).lateNotifications).toBe(4);
    expect(alerts()).toContain("provider events arriving late or not at all");
  });

  it("alerts for more than a few events nobody signed in an hour", async () => {
    await ownerDb.providerEvent.createMany({
      data: Array.from({ length: 6 }, () => ({
        id: newId(),
        provider: "memory",
        rawBody: "{}",
        signatureValid: false,
      })),
    });

    expect((await watch()).forgedEvents).toBeGreaterThanOrEqual(6);
    expect(alerts()).toContain("provider events with bad signatures");
  });

  it("alerts when more than one text message in ten fails", async () => {
    const shop = await createDemoShop(opsDb);
    // As the schema owner, inside the business: row-level security binds it too.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.smsMessage.createMany({
        data: Array.from({ length: 20 }, (_, at) => ({
          body: "Thank you",
          businessId: shop.businessId,
          id: newId(),
          kind: "RECEIPT" as const,
          segments: 1,
          status: at < 3 ? ("FAILED" as const) : ("SENT" as const),
          to: "+233241234567",
        })),
      });
    });

    expect((await watch(new Date(), shop)).smsFailing).toBe(true);
    expect(alerts()).toContain("text messages failing");
  });

  it("alerts for a phone holding sales for more than a day", async () => {
    const shop = await createDemoShop(opsDb);
    await opsDb.device.update({
      data: { oldestQueuedAt: new Date(Date.now() - 25 * HOUR) },
      where: {
        businessId_id: { businessId: shop.businessId, id: shop.deviceId },
      },
    });

    expect((await watch(new Date(), shop)).stalePhones).toBe(1);
    expect(alerts()).toContain("phones holding sales for more than a day");
  });

  it("alerts for an application waiting more than a day for its answer", async () => {
    const shop = await createDemoShop(opsDb, { businessStatus: "SUBMITTED" });
    await opsDb.verificationCase.upsert({
      create: {
        businessId: shop.businessId,
        submittedAt: new Date(Date.now() - 25 * HOUR),
      },
      update: { submittedAt: new Date(Date.now() - 25 * HOUR) },
      where: { businessId: shop.businessId },
    });

    expect((await watch(new Date(), shop)).waitingApplications).toBe(1);
    expect(alerts()).toContain("applications waiting more than a day");
  });
});
