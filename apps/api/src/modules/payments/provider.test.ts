import { type DigitalSaleWire, newId } from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { onPlan } from "../../../test/shop";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  heldCharge,
  memoryProvider,
  recordSettlement,
  settleCharge,
  signedEvent,
} from "./infra/memory-provider";

// Omari's own fee is a platform setting shared by every test file's
// database. This file reads it as 1.5% without writing it anywhere.
/*
 * The provider port and the memory provider behind it (design 8.1, build
 * plan 4.2): the scripts that play each payment scenario of section 9, and
 * what a payment costs, fixed on the attempt.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const provider = memoryProvider(SECRET);
const all = async <T>(items: AsyncIterable<T>): Promise<T[]> => {
  const list: T[] = [];
  for await (const item of items) list.push(item);
  return list;
};
const today = () => ({
  from: new Date(Date.now() - 3_600_000),
  to: new Date(Date.now() + 3_600_000),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const chargeOf = (msisdn: string, reference = `omr_${newId()}`) => ({
  amountMinor: 9000n,
  description: "Adwoa's Provisions, sale K7-000001",
  msisdn,
  network: "MTN" as const,
  notifyUrl: "http://127.0.0.1:1/v1/webhooks/memory",
  payeeCode: "mem_payee_test",
  platformFeeMinor: 135n,
  reference,
});

describe("the memory provider, as any provider is asked", () => {
  it("takes a charge, says where it stands, and reports it once paid, with its fee", async () => {
    const charge = chargeOf("+233241234567");
    expect(await provider.charge(charge)).toMatchObject({
      providerReference: `mem_${charge.reference}`,
      status: "pending",
    });
    expect(await provider.fetchStatus(charge.reference)).toEqual({
      status: "pending",
    });

    const event = settleCharge(SECRET, charge.reference, "succeeded");
    const raw = Buffer.from(event.body);
    expect(
      provider.verifyEvent(raw, { "x-omari-signature": event.signature }),
    ).toBe(true);
    // 1.95% of GHS 90.00 is 175.5 pesewas: 1.76.
    expect(provider.parseEvent(raw)).toMatchObject({
      amountMinor: 9000n,
      currency: "GHS",
      feeMinor: 176n,
      kind: "charge.success",
      reference: charge.reference,
    });
    expect(await provider.fetchStatus(charge.reference)).toEqual({
      amountMinor: 9000n,
      feeMinor: 176n,
      providerReference: `mem_${charge.reference}`,
      status: "succeeded",
    });
    const listed = (await all(provider.listTransactions(today()))).find(
      (row) => row.reference === charge.reference,
    );
    expect(listed).toMatchObject({
      amountMinor: 9000n,
      feeMinor: 176n,
      payeeCode: "mem_payee_test",
      status: "succeeded",
    });
    // Nothing from another day.
    expect(
      await all(
        provider.listTransactions({
          from: new Date("2020-01-01"),
          to: new Date("2020-01-02"),
        }),
      ),
    ).toEqual([]);
  });

  it("plays each scripted ending of a payer's number", async () => {
    const declined = chargeOf("+233241234500");
    await provider.charge(declined);
    settleCharge(SECRET, declined.reference, "failed");
    expect(await provider.fetchStatus(declined.reference)).toEqual({
      code: "DECLINED",
      status: "failed",
    });

    expect(await provider.charge(chargeOf("+233241234501"))).toEqual({
      providerReference: null,
      status: "refused",
    });

    // No answer, and the provider never had it (S4).
    const lost = chargeOf("+233241234502");
    expect(await provider.charge(lost)).toEqual({
      providerReference: null,
      status: "unknown",
    });
    expect(await provider.fetchStatus(lost.reference)).toEqual({
      status: "not_found",
    });
    expect(
      (await all(provider.listTransactions(today()))).some(
        (row) => row.reference === lost.reference,
      ),
    ).toBe(false);

    // No answer, but the provider did take it (S4).
    const taken = chargeOf("+233241234505");
    expect((await provider.charge(taken)).status).toBe("unknown");
    expect(await provider.fetchStatus(taken.reference)).toEqual({
      status: "pending",
    });

    // A charge it was never sent: it cannot say, like a provider out of reach.
    await expect(provider.fetchStatus(`omr_${newId()}`)).rejects.toThrow();
  });

  it("signs its events, and nothing else passes for one", () => {
    const event = signedEvent(SECRET, {
      amount: 9000n,
      kind: "charge.success",
      reference: "omr_x",
    });
    const raw = Buffer.from(event.body);
    const headers = { "x-omari-signature": event.signature };
    expect(provider.verifyEvent(raw, headers)).toBe(true);
    expect(
      provider.verifyEvent(
        Buffer.from(event.body.replace("9000", "9001")),
        headers,
      ),
    ).toBe(false);
    expect(provider.verifyEvent(raw, {})).toBe(false);
    expect(provider.verifyEvent(raw, { "x-omari-signature": "00" })).toBe(
      false,
    );
    expect(
      memoryProvider("another-secret-of-enough-length").verifyEvent(
        raw,
        headers,
      ),
    ).toBe(false);
    expect(provider.parseEvent(Buffer.from("not json"))).toBeNull();
    expect(
      provider.parseEvent(Buffer.from('{"kind":"charge.success"}')),
    ).toBeNull();
  });

  it("reports what it paid out to a payee, and for which charges (S14)", async () => {
    const payeeCode = `mem_payee_${newId()}`;
    const paid = recordSettlement({
      amountMinor: 45_000n,
      payeeCode,
      references: ["omr_a", "omr_b"],
    });
    expect(
      (await all(provider.listSettlements(today(), []))).filter(
        (row) => row.payeeCode === payeeCode,
      ),
    ).toEqual([paid]);
  });
});

let counter = 0;
/** A digital sale of two Milo with a payment started from a payer's number. */
async function payment(shop: DemoShop, msisdn: string) {
  counter++;
  const sale: DigitalSaleWire = {
    lines: [
      {
        id: newId(),
        lineTotal: "9000",
        name: "Milo 400g",
        quantity: "2000",
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    number: `K7-${String(800_000 + counter)}`,
    saleId: newId(),
    tenders: [{ amount: "9000", id: newId(), method: "QR" }],
    total: "9000",
  };
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(sale)
    .expect(201);
  const { payToken } = created.body as { payToken: string };
  const started = await request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn, network: "MTN" });
  return { payToken, saleId: sale.saleId, started };
}

const attemptOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      orderBy: { initiatedAt: "desc" },
      where: { tender: { saleId } },
    }),
  );
const saleStatus = async (shop: DemoShop, saleId: string) =>
  (
    await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: saleId } }),
    )
  ).status;
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body);

describe("what a payment costs", () => {
  it("fixes Omari's fee on the attempt, and takes the provider's fee and the net from its event", async () => {
    const shop = await createDemoShop(opsDb);
    const planId = await onPlan(shop.businessId, { feeBasisPoints: 150 });
    const { saleId, started } = await payment(shop, "0241234567");
    expect(started.status).toBe(202);
    const before = await attemptOf(shop, saleId);
    // 1.5% of GHS 90.00, the plan's rate.
    expect(before).toMatchObject({
      netAmount: null,
      platformFee: 135n,
      provider: "memory",
      providerFee: null,
      providerReference: `mem_${before.requestReference}`,
      status: "PENDING",
    });
    // The provider was sent the fee and the payee with the charge.
    expect(heldCharge(before.requestReference)).toMatchObject({
      amountMinor: 9000n,
      payeeCode: before.providerPayeeCode,
      platformFeeMinor: 135n,
    });

    await deliver(
      settleCharge(SECRET, before.requestReference, "succeeded"),
    ).expect(200);
    // 90.00 less 1.76 to the provider and 1.35 to Omari.
    expect(await attemptOf(shop, saleId)).toMatchObject({
      netAmount: 8689n,
      platformFee: 135n,
      providerFee: 176n,
      status: "SUCCEEDED",
    });
    expect(await saleStatus(shop, saleId)).toBe("COMPLETED");

    // None of it can be rewritten, whoever writes.
    const asOwnerRole = (sql: string) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.$executeRawUnsafe(sql);
      });
    for (const column of ["platform_fee = 0", "amount = 1"])
      await expect(
        asOwnerRole(
          `UPDATE payment_attempt SET ${column} WHERE id = '${before.id}'`,
        ),
      ).rejects.toThrow(/amount and fee of attempt .* cannot change/);
    for (const column of ["provider_fee = 0", "net_amount = 9000"])
      await expect(
        asOwnerRole(
          `UPDATE payment_attempt SET ${column} WHERE id = '${before.id}'`,
        ),
      ).rejects.toThrow(/is written once/);
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.paymentAttempt.updateMany({
          data: { platformFee: 0n },
          where: { id: before.id },
        }),
      ),
    ).rejects.toThrow(/permission denied/);

    // A change of the plan's rate reaches the next payment only.
    await opsDb.plan.update({
      data: { feeBasisPoints: 200 },
      where: { id: planId },
    });
    const next = await payment(shop, "0241234567");
    expect(next.started.status).toBe(202);
    expect((await attemptOf(shop, next.saleId)).platformFee).toBe(180n);
    expect((await attemptOf(shop, saleId)).platformFee).toBe(135n);
  });
});

describe("the scripted scenarios, through the API", () => {
  it("S4: no answer to the charge leaves the attempt unknown and refuses a second charge; the payment can still arrive", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId, started } = await payment(shop, "0241234505");
    expect(started.status).toBe(202);
    const attempt = await attemptOf(shop, saleId);
    expect(attempt).toMatchObject({
      providerReference: null,
      status: "UNKNOWN",
    });
    // Money may be moving: nobody is charged again (INV-6).
    const again = await request(app)
      .post(`/v1/pay/${payToken}/attempts`)
      .send({ msisdn: "0241234567", network: "MTN" });
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe("ATTEMPT_IN_PROGRESS");
    // The provider did have it, and the customer approves.
    await deliver(
      settleCharge(SECRET, attempt.requestReference, "succeeded"),
    ).expect(200);
    expect(await attemptOf(shop, saleId)).toMatchObject({
      providerReference: `mem_${attempt.requestReference}`,
      status: "SUCCEEDED",
    });
    expect(await saleStatus(shop, saleId)).toBe("COMPLETED");
  });

  it("S6: a confirmation for the wrong amount never completes the sale", async () => {
    const shop = await createDemoShop(opsDb);
    const { saleId } = await payment(shop, "0241234506");
    const attempt = await attemptOf(shop, saleId);
    await deliver(
      settleCharge(SECRET, attempt.requestReference, "succeeded", 8000n),
    ).expect(200);
    expect(await attemptOf(shop, saleId)).toMatchObject({
      status: "SUCCEEDED",
    });
    expect(await saleStatus(shop, saleId)).toBe("AWAITING_PAYMENT");
    const event = await opsDb.providerEvent.findFirstOrThrow({
      where: { reference: attempt.requestReference },
    });
    expect(event.processingError).toBe("AMOUNT_MISMATCH");
  });

  it("answers an unknown provider's webhook with not found, and a forged event with a refusal", async () => {
    await request(app)
      .post("/v1/webhooks/paystack")
      .set("Content-Type", "application/json")
      .send("{}")
      .expect(404);
    const event = signedEvent(SECRET, {
      amount: 9000n,
      kind: "charge.success",
      reference: `omr_${newId()}`,
    });
    await deliver({ ...event, signature: "00" }).expect(401);
  });
});
