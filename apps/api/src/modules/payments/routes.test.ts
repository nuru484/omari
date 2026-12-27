import { type DigitalSaleWire, newId } from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { salesRoutes } from "../sales";
import { sign, signedEvent } from "./infra/memory-provider";

// Exercises create-digital-sale, complete-digital-sale, pay-view,
// start-attempt and receive-event through the HTTP boundary, against the
// memory provider.
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

let counter = 0;
function digitalSale(
  shop: DemoShop,
  change: Partial<DigitalSaleWire> = {},
): DigitalSaleWire {
  counter++;
  return {
    saleId: newId(),
    number: `K7-${String(counter).padStart(6, "0")}`,
    lines: [
      {
        id: newId(),
        variantId: shop.variantId,
        name: "Milo 400g",
        quantity: "2000",
        unitPrice: "4500",
        lineTotal: "9000",
      },
    ],
    tenders: [{ id: newId(), method: "QR", amount: "9000" }],
    total: "9000",
    ...change,
  };
}

const create = (shop: DemoShop, sale: unknown, on = app) =>
  request(on)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(sale as object);

const start = (token: string, msisdn = "0241234567") =>
  request(app)
    .post(`/v1/pay/${token}/attempts`)
    .send({ msisdn, network: "MTN" });

const view = (token: string) => request(app).get(`/v1/pay/${token}`);

// Each delivery from an address of its own, unless a test names one: only so
// many forgeries from one address are kept.
const newAddress = () =>
  `10.${[0, 0, 0].map(() => String(randomInt(256))).join(".")}`;
const deliver = (
  event: { body: string; signature: string },
  from = newAddress(),
) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("X-Forwarded-For", from)
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body);

const onHand = (shop: DemoShop) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findUniqueOrThrow({
      where: {
        businessId_branchId_variantId: {
          branchId: shop.branchId,
          businessId: shop.businessId,
          variantId: shop.variantId,
        },
      },
    });
    return position.onHand;
  });

const stored = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.sale.findFirstOrThrow({
      include: { tenders: { include: { attempts: true } } },
      where: { id: saleId },
    }),
  );

const movements = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.stockMovement.count({ where: { sourceId: saleId } }),
  );

/** A shop with a digital sale whose customer has started paying. */
async function payingShop(msisdn?: string) {
  const shop = await createDemoShop(opsDb);
  const sale = digitalSale(shop);
  const created = await create(shop, sale).expect(201);
  const token = (created.body as { payToken: string }).payToken;
  await start(token, msisdn).expect(202);
  const { tenders } = await stored(shop, sale.saleId);
  const attempt = tenders[0]?.attempts[0];
  if (!attempt) throw new Error("no attempt was stored");
  return { attempt, sale, shop, token };
}

describe("POST /v1/sales/digital", () => {
  it("creates a sale that waits for payment: a pay token, a pending QR tender, and no stock moved", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = digitalSale(shop);

    const response = await create(shop, sale).expect(201);

    const body = response.body as { expiresAt: string; payToken: string };
    expect(body.payToken).toMatch(/^[0-9A-Za-z]{22}$/);
    const minutes = (Date.parse(body.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    const row = await stored(shop, sale.saleId);
    expect(row).toMatchObject({
      payToken: body.payToken,
      status: "AWAITING_PAYMENT",
      total: 9000n,
    });
    expect(row.completedAt).toBeNull();
    expect(row.tenders).toMatchObject([
      { evidenceClass: "PROVIDER_VERIFIED", method: "QR", status: "PENDING" },
    ]);
    expect(await movements(shop, sale.saleId)).toBe(0);
    expect(await onHand(shop)).toBe(20_000n);
  });

  it("answers a retry of the same sale with the same token", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = digitalSale(shop);
    const first = await create(shop, sale).expect(201);
    const again = await create(shop, sale).expect(201);
    expect(again.body).toEqual(first.body);
  });

  it("refuses an app below the minimum version, or one that does not say its version (design 3.8)", async () => {
    const shop = await createDemoShop(opsDb);
    const strict = createApp({
      mount: (app) => {
        app.use("/v1", salesRoutes({ minimumAppVersion: "2.0.0" }));
      },
      ready: () => Promise.resolve(true),
    });
    const sale = digitalSale(shop);

    const old = await create(shop, sale, strict).expect(426);
    expect(old.body).toMatchObject({ code: "APP_VERSION_TOO_OLD" });
    await request(strict)
      .post("/v1/sales/digital")
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .send(sale)
      .expect(426);
    await create(shop, sale, strict).set("X-App-Version", "2.0.0").expect(201);
  });

  it("refuses a phone it does not know, a cash tender, and numbers that do not agree, saving nothing", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = digitalSale(shop);
    await request(app)
      .post("/v1/sales/digital")
      .set("X-App-Version", "1.0.0")
      .send(sale)
      .expect(401);
    await create(shop, {
      ...sale,
      tenders: [{ id: newId(), method: "CASH", amount: "9000" }],
    }).expect(400);
    const wrong = await create(shop, { ...sale, total: "8000" }).expect(422);
    expect(wrong.body).toMatchObject({ code: "AMOUNT_MISMATCH" });
    const unknown = digitalSale(shop);
    unknown.lines = unknown.lines.map((line) => ({
      ...line,
      variantId: newId(),
    }));
    await create(shop, unknown).expect(404);
    const rows = await withTenant(shop.businessId, (tx) => tx.sale.count());
    expect(rows).toBe(0);
  });
});

describe("the payment page's API", () => {
  it("shows the business, the amount, what is being bought and that it can be paid, and nothing else", async () => {
    const shop = await createDemoShop(opsDb, { name: "Ama's Provisions" });
    const sale = digitalSale(shop);
    const created = await create(shop, sale).expect(201);
    const { payToken } = created.body as { payToken: string };

    const response = await view(payToken).expect(200);

    // No ids, no customer, no cost, no seller: what the paying customer
    // can see on the counter anyway.
    expect(response.body).toEqual({
      amount: "9000",
      business: "Ama's Provisions",
      items: [{ count: "2000", lineTotal: "9000", name: "Milo 400g" }],
      logoUrl: null,
      number: sale.number,
      paused: false,
      purpose: "SALE",
      receiptPath: null,
      saleTotal: "9000",
      state: "PAYABLE",
    });
  });

  it("answers not found for a token it never issued", async () => {
    const response = await view("0123456789abcdefghijkl").expect(404);
    expect(response.body).toMatchObject({ code: "NOT_FOUND" });
    await start("0123456789abcdefghijkl").expect(404);
  });

  it("starts one payment: the attempt is pending with a reference of its own, and a second try waits (INV-6)", async () => {
    const { attempt, token } = await payingShop();

    expect(attempt).toMatchObject({
      amount: 9000n,
      channel: "QR_DYNAMIC",
      payerMsisdn: "+233241234567",
      payerNetwork: "MTN",
      provider: "memory",
      requestReference: `omr_${attempt.id}`,
      status: "PENDING",
    });
    expect((await view(token)).body).toMatchObject({ state: "WAITING" });
    const second = await start(token).expect(409);
    expect(second.body).toMatchObject({ code: "ATTEMPT_IN_PROGRESS" });
  });

  it("refuses a number that is not Ghanaian", async () => {
    const shop = await createDemoShop(opsDb);
    const created = await create(shop, digitalSale(shop)).expect(201);
    const { payToken } = created.body as { payToken: string };
    await start(payToken, "12345").expect(400);
  });

  it("fails the attempt when the provider refuses the charge, and lets the customer try again", async () => {
    const { attempt, shop, sale, token } = await payingShop("0241234501");
    expect(attempt.status).toBe("FAILED");
    expect((await view(token)).body).toMatchObject({ state: "FAILED" });

    await start(token).expect(202);

    const { tenders } = await stored(shop, sale.saleId);
    const references = tenders[0]?.attempts.map((a) => a.requestReference);
    expect(new Set(references).size).toBe(2);
  });

  it("leaves the attempt unknown when the provider does not answer, and offers no second charge", async () => {
    const { attempt, token } = await payingShop("0241234502");
    expect(attempt.status).toBe("UNKNOWN");
    expect((await view(token)).body).toMatchObject({ state: "WAITING" });
    await start(token).expect(409);
  });

  it("refuses to start a payment on a sale that has expired", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = digitalSale(shop);
    const created = await create(shop, sale).expect(201);
    const { payToken } = created.body as { payToken: string };
    await withTenant(shop.businessId, (tx) =>
      tx.sale.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
        where: { id: sale.saleId },
      }),
    );

    expect((await view(payToken)).body).toMatchObject({ state: "EXPIRED" });
    const response = await start(payToken).expect(410);
    expect(response.body).toMatchObject({ code: "SALE_EXPIRED" });
  });
});

describe("POST /v1/webhooks/memory", () => {
  it("completes the sale on a signed success: attempt, tender, sale, movement and stock, and the phone and the page both see Paid (S2)", async () => {
    const { attempt, sale, shop, token } = await payingShop();

    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    ).expect(200);

    const row = await stored(shop, sale.saleId);
    expect(row.status).toBe("COMPLETED");
    expect(row.completedAt).not.toBeNull();
    expect(row.tenders[0]).toMatchObject({
      evidenceClass: "PROVIDER_VERIFIED",
      status: "CONFIRMED",
    });
    expect(row.tenders[0]?.attempts[0]).toMatchObject({
      confirmedVia: "EVENT",
      status: "SUCCEEDED",
    });
    expect(await movements(shop, sale.saleId)).toBe(1);
    expect(await onHand(shop)).toBe(18_000n);
    expect((await view(token)).body).toMatchObject({ state: "PAID" });
    const phone = await request(app)
      .get(`/v1/sales/${sale.saleId}/payment`)
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .expect(200);
    expect(phone.body).toMatchObject({ state: "PAID" });
    const events = await opsDb.outboxEvent.count({
      where: { aggregateId: sale.saleId, type: "sale.completed" },
    });
    expect(events).toBe(1);
  });

  it("does nothing the second time: the same event again, then a new event for the same payment (S3)", async () => {
    const { attempt, sale, shop } = await payingShop();
    const event = signedEvent(SECRET, {
      amount: 9000n,
      kind: "charge.success",
      reference: attempt.requestReference,
    });

    await deliver(event).expect(200);
    await deliver(event).expect(200);
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    ).expect(200);

    expect(await movements(shop, sale.saleId)).toBe(1);
    expect(await onHand(shop)).toBe(18_000n);
    const kept = await opsDb.providerEvent.count({
      where: { reference: attempt.requestReference },
    });
    expect(kept).toBe(2);
  });

  it("keeps only the start of a forged event, however much was sent", async () => {
    const padding = "x".repeat(50_000);
    const body = JSON.stringify({ padding, reference: `forged_${newId()}` });

    await deliver({ body, signature: "0".repeat(64) }).expect(401);

    const kept = await opsDb.providerEvent.findFirstOrThrow({
      orderBy: { receivedAt: "desc" },
      where: { signatureValid: false },
    });
    expect(body.startsWith(kept.rawBody)).toBe(true);
    expect(kept.rawBody.length).toBe(2000);
  });

  it("keeps so many forgeries from one address and refuses the rest without a row", async () => {
    const reference = `forged_${newId()}`;
    const from = newAddress();
    const forged = {
      body: JSON.stringify({ reference }),
      signature: "0".repeat(64),
    };

    for (let sent = 0; sent < 23; sent++)
      await deliver(forged, from).expect(401);

    const before = await opsDb.providerEvent.count({
      where: { rawBody: forged.body },
    });
    // Twenty in the hour; the hour may turn while this runs.
    expect(before).toBeGreaterThanOrEqual(20);
    expect(before).toBeLessThan(23);
  });

  it("shows a sale's payment to phones of its own branch only", async () => {
    const { sale, shop } = await payingShop();
    const read = () =>
      request(app)
        .get(`/v1/sales/${sale.saleId}/payment`)
        .set("Authorization", `Bearer ${shop.deviceToken}`);
    await read().expect(200);

    const { businessId } = shop;
    const id = newId();
    await opsDb.branch.create({ data: { businessId, id, name: "Second" } });
    await opsDb.device.update({
      data: { branchId: id },
      where: { businessId_id: { businessId, id: shop.deviceId } },
    });
    await read().expect(404);
  });

  it("completes once when two different events for one payment arrive together (INV-5)", async () => {
    const { attempt, sale, shop } = await payingShop();
    const event = () =>
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      });

    await Promise.all([deliver(event()), deliver(event()), deliver(event())]);

    expect(await movements(shop, sale.saleId)).toBe(1);
    expect(await onHand(shop)).toBe(18_000n);
  });

  it("stores a forged event as invalid and changes nothing", async () => {
    const { attempt, sale, shop } = await payingShop();
    const forged = signedEvent("not the provider's secret", {
      amount: 9000n,
      kind: "charge.success",
      reference: attempt.requestReference,
    });

    await deliver(forged).expect(401);

    expect((await stored(shop, sale.saleId)).status).toBe("AWAITING_PAYMENT");
    const kept = await opsDb.providerEvent.findMany({
      where: { reference: attempt.requestReference },
    });
    expect(kept).toMatchObject([{ eventId: null, signatureValid: false }]);

    // A forged event cannot take a real event's id either.
    const { id } = JSON.parse(forged.body) as { id: string };
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        id,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    ).expect(200);
    expect((await stored(shop, sale.saleId)).status).toBe("COMPLETED");
  });

  it("takes the money as received but does not complete the sale when the amount is wrong (S6, INV-12)", async () => {
    const { attempt, sale, shop, token } = await payingShop();

    await deliver(
      signedEvent(SECRET, {
        amount: 8000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    ).expect(200);

    const row = await stored(shop, sale.saleId);
    expect(row.status).toBe("AWAITING_PAYMENT");
    expect(row.tenders[0]?.attempts[0]?.status).toBe("SUCCEEDED");
    expect(await movements(shop, sale.saleId)).toBe(0);
    // Money arrived, so the page must not offer another charge.
    expect((await view(token)).body).toMatchObject({ state: "WAITING" });
    const event = await opsDb.providerEvent.findFirstOrThrow({
      where: { reference: attempt.requestReference },
    });
    expect(event.processingError).toBe("AMOUNT_MISMATCH");
  });

  it("does not complete a sale that expired before the money came (S5, INV-13)", async () => {
    const { attempt, sale, shop } = await payingShop();
    await withTenant(shop.businessId, (tx) =>
      tx.sale.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
        where: { id: sale.saleId },
      }),
    );

    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    ).expect(200);

    const row = await stored(shop, sale.saleId);
    expect(row.status).toBe("AWAITING_PAYMENT");
    expect(row.tenders[0]?.attempts[0]?.status).toBe("SUCCEEDED");
    expect(await onHand(shop)).toBe(20_000n);
    const event = await opsDb.providerEvent.findFirstOrThrow({
      where: { reference: attempt.requestReference },
    });
    expect(event.processingError).toBe("LATE_SUCCESS");
  });

  it("fails the attempt when the customer declines, and a new try gets a new reference", async () => {
    const { attempt, sale, shop, token } = await payingShop();

    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.failed",
        reference: attempt.requestReference,
      }),
    ).expect(200);

    expect((await view(token)).body).toMatchObject({ state: "FAILED" });
    await start(token).expect(202);
    const { tenders } = await stored(shop, sale.saleId);
    expect(tenders[0]?.attempts.map((a) => a.status).sort()).toEqual([
      "FAILED",
      "PENDING",
    ]);
  });

  it("keeps a signed event it cannot place, and one it cannot read", async () => {
    const reference = `omr_${newId()}`;
    await deliver(
      signedEvent(SECRET, { amount: 100n, kind: "charge.success", reference }),
    ).expect(200);
    const event = await opsDb.providerEvent.findFirstOrThrow({
      where: { reference },
    });
    expect(event.processingError).toBe("ATTEMPT_NOT_FOUND");

    await deliver({ body: "{}", signature: sign(SECRET, "{}") }).expect(200);
    const unread = await opsDb.providerEvent.findFirstOrThrow({
      orderBy: { receivedAt: "desc" },
      where: { rawBody: "{}" },
    });
    expect(unread).toMatchObject({
      processingError: "UNREADABLE",
      signatureValid: true,
    });
  });
});

describe("GET /v1/sales/:id/payment", () => {
  it("does not show one business's sale to another's phone", async () => {
    const { sale } = await payingShop();
    const other = await createDemoShop(opsDb);
    await request(app)
      .get(`/v1/sales/${sale.saleId}/payment`)
      .set("Authorization", `Bearer ${other.deviceToken}`)
      .expect(404);
  });
});
