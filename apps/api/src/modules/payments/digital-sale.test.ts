import {
  type DigitalSaleRecordWire,
  newId,
  type SalePaymentView,
} from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { addCredits } from "../messaging";
import { expireSales } from "./expire-sales.usecase";
// The memory provider's own test hooks: a test plays the provider's part.
import { settleCharge, signedEvent } from "./infra/memory-provider";
import { sweepAttempts } from "./sweep.usecase";

/*
 * A sale the customer pays by mobile money (design 7.9, build plan 4.4):
 * stock is held while they pay, other tenders wait with it, and it ends
 * paid, expired or cancelled, each once. Scenarios S2, S5 and S15.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const MINUTE = 60_000;

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

let counter = 0;
/** So many Milo at GHS 45.00, paid by QR unless told otherwise. */
function saleOf(
  shop: DemoShop,
  pieces: number,
  change: Partial<DigitalSaleRecordWire> = {},
): DigitalSaleRecordWire {
  counter++;
  const total = String(pieces * 4500);
  return {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(600_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: total, id: newId(), method: "QR", reference: null }],
    total,
    ...change,
  };
}

const create = (shop: DemoShop, record: DigitalSaleRecordWire) =>
  request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(record);
const created = async (shop: DemoShop, record: DigitalSaleRecordWire) =>
  (await create(shop, record).expect(201)).body as {
    expiresAt: string;
    payToken: string;
    saleCode: string;
  };
const pay = (payToken: string, msisdn = "0241234507") =>
  request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn, network: "MTN" });
const cancel = (shop: DemoShop, saleId: string) =>
  request(app)
    .post(`/v1/sales/${saleId}/cancel`)
    .set("Authorization", `Bearer ${shop.deviceToken}`);
const waiting = async (shop: DemoShop, saleId: string) =>
  (
    await request(app)
      .get(`/v1/sales/${saleId}/payment`)
      .set("Authorization", `Bearer ${shop.deviceToken}`)
      .expect(200)
  ).body as SalePaymentView;
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);

const stateOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findFirstOrThrow({
      where: { variantId: shop.variantId },
    });
    const sale = await tx.sale.findFirstOrThrow({
      include: { tenders: { orderBy: { amount: "desc" } } },
      where: { id: saleId },
    });
    return {
      holds: (
        await tx.stockReservation.findMany({
          select: { quantity: true, status: true },
          where: { saleId },
        })
      ).map((hold) => `${hold.status} ${String(hold.quantity)}`),
      onHand: position.onHand,
      reserved: position.reserved,
      sale: sale.status,
      tenders: sale.tenders.map(
        (tender) => `${tender.method} ${tender.status}`,
      ),
    };
  });
const attemptOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      orderBy: { initiatedAt: "desc" },
      where: { tender: { saleId } },
    }),
  );
const later = (ms: number) => new Date(Date.now() + ms);

describe("a sale paid by mobile money (S2)", () => {
  it("holds its stock, takes cash and credit beside the QR, and stands whole once the payment is confirmed", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    const customerId = newId();
    await withTenant(shop.businessId, (tx) =>
      tx.customer.create({
        data: {
          businessId: shop.businessId,
          id: customerId,
          name: "Ama Mensah",
          phone: `+23324${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`,
        },
      }),
    );
    // Four Milo, GHS 180.00: 50.00 cash in hand, 40.00 on credit, 90.00 by QR.
    const qr = newId();
    const record = saleOf(shop, 4, {
      customerId,
      tenders: [
        { amount: "5000", id: newId(), method: "CASH", reference: null },
        { amount: "4000", id: newId(), method: "CREDIT", reference: null },
        { amount: "9000", id: qr, method: "QR", reference: null },
      ],
    });
    const before = Date.now();
    const made = await created(shop, record);
    expect(made.saleCode).toMatch(/^\d{6}$/);
    expect(made.payToken).toMatch(/^[0-9A-Za-z]{22}$/);
    const wait = new Date(made.expiresAt).getTime() - before;
    expect(wait).toBeGreaterThan(14 * MINUTE);
    expect(wait).toBeLessThanOrEqual(15 * MINUTE + 5000);

    // Nothing has left the shelf: four are held, and nothing is final.
    expect(await stateOf(shop, record.saleId)).toEqual({
      holds: ["HELD 4000"],
      onHand: 10_000n,
      reserved: 4_000n,
      sale: "AWAITING_PAYMENT",
      tenders: ["QR PENDING", "CASH PENDING", "CREDIT PENDING"],
    });
    expect(await waiting(shop, record.saleId)).toMatchObject({
      amount: "9000",
      giveBack: [],
      saleCode: made.saleCode,
      state: "PAYABLE",
    });
    // Sent again, it is the same sale, with the same token and code.
    expect(await created(shop, record)).toEqual(made);
    expect((await stateOf(shop, record.saleId)).reserved).toBe(4_000n);

    // The customer pays the QR's part, and only that.
    await pay(made.payToken).expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    expect(attempt).toMatchObject({ amount: 9000n, tenderId: qr });
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));

    expect(await stateOf(shop, record.saleId)).toEqual({
      holds: ["CONVERTED 4000"],
      onHand: 6_000n,
      reserved: 0n,
      sale: "COMPLETED",
      tenders: ["QR CONFIRMED", "CASH CONFIRMED", "CREDIT CONFIRMED"],
    });
    const kept = await withTenant(shop.businessId, async (tx) => ({
      balance: (
        await tx.customer.findFirstOrThrow({ where: { id: customerId } })
      ).balance,
      credit: await tx.creditEntry.findMany({
        select: { amount: true, type: true },
        where: { saleId: record.saleId },
      }),
      evidence: (
        await tx.saleTender.findMany({
          orderBy: { amount: "desc" },
          select: { evidenceClass: true },
          where: { saleId: record.saleId },
        })
      ).map((tender) => tender.evidenceClass),
      movements: await tx.stockMovement.findMany({
        select: { quantity: true, type: true },
        where: { sourceId: record.saleId },
      }),
      receipts: await tx.receipt.count({ where: { saleId: record.saleId } }),
    }));
    expect(kept).toEqual({
      balance: 4000n,
      credit: [{ amount: 4000n, type: "CHARGE" }],
      // Only the QR's money is the provider's word (INV-9).
      evidence: ["PROVIDER_VERIFIED", "MERCHANT_REPORTED", "MERCHANT_REPORTED"],
      movements: [{ quantity: -4000n, type: "SALE" }],
      receipts: 1,
    });
    expect(await waiting(shop, record.saleId)).toMatchObject({
      expiresAt: null,
      state: "PAID",
    });
  });

  it("must have exactly one digital tender, and agree with itself", async () => {
    const shop = await createDemoShop(opsDb);
    const two = saleOf(shop, 2, {
      tenders: [
        { amount: "4500", id: newId(), method: "QR", reference: null },
        { amount: "4500", id: newId(), method: "USSD", reference: null },
      ],
    });
    expect(code(await create(shop, two).expect(400))).toBe("VALIDATION_FAILED");
    const none = saleOf(shop, 2, {
      tenders: [
        { amount: "9000", id: newId(), method: "CASH", reference: null },
      ],
    });
    expect(code(await create(shop, none).expect(400))).toBe(
      "VALIDATION_FAILED",
    );
    const short = saleOf(shop, 2, { total: "9001" });
    expect(code(await create(shop, short).expect(422))).toBe("AMOUNT_MISMATCH");
    const credit = saleOf(shop, 2, {
      tenders: [
        { amount: "4500", id: newId(), method: "CREDIT", reference: null },
        { amount: "4500", id: newId(), method: "QR", reference: null },
      ],
    });
    expect(code(await create(shop, credit).expect(422))).toBe(
      "CUSTOMER_REQUIRED",
    );
    // Nothing was held for any of them.
    const position = await opsDb.stockPosition.findFirstOrThrow({
      where: { businessId: shop.businessId },
    });
    expect(position.reserved).toBe(0n);
  });
});

describe("the last unit (S15)", () => {
  it("goes to one of fifty sales that ask for it at once", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 1_000n });
    const answers = await Promise.all(
      Array.from({ length: 50 }, () => create(shop, saleOf(shop, 1))),
    );
    const statuses = answers.map((answer) => answer.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(49);
    expect(
      new Set(answers.filter((answer) => answer.status === 409).map(code)),
    ).toEqual(new Set(["INSUFFICIENT_STOCK"]));
    const position = await opsDb.stockPosition.findFirstOrThrow({
      where: { businessId: shop.businessId },
    });
    expect(position).toMatchObject({ onHand: 1_000n, reserved: 1_000n });
    expect(
      await opsDb.stockReservation.count({
        where: { businessId: shop.businessId, status: "HELD" },
      }),
    ).toBe(1);
  });

  it("may be sold anyway only where the business allows it, and the sale is then flagged", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 1_000n });
    const eager = saleOf(shop, 3, { sellAnyway: true });
    // The seller's wish alone is not enough.
    expect(code(await create(shop, eager).expect(409))).toBe(
      "INSUFFICIENT_STOCK",
    );
    await opsDb.businessSettings.upsert({
      create: { businessId: shop.businessId, oversellDigital: true },
      update: { oversellDigital: true },
      where: { businessId: shop.businessId },
    });
    // Allowed, and still only when the seller says so.
    expect(code(await create(shop, saleOf(shop, 3)).expect(409))).toBe(
      "INSUFFICIENT_STOCK",
    );
    const made = await created(shop, eager);
    await pay(made.payToken).expect(202);
    const attempt = await attemptOf(shop, eager.saleId);
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: eager.saleId } }),
    );
    expect(sale).toMatchObject({
      flags: ["NEGATIVE_STOCK"],
      status: "COMPLETED",
    });
    expect((await stateOf(shop, eager.saleId)).onHand).toBe(-2_000n);
  });
});

describe("a sale nobody pays", () => {
  it("expires after its wait: the stock is free again and the cash goes back", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 5_000n });
    const record = saleOf(shop, 2, {
      tenders: [
        { amount: "4000", id: newId(), method: "CASH", reference: null },
        { amount: "5000", id: newId(), method: "QR", reference: null },
      ],
    });
    const made = await created(shop, record);
    // Not yet: fourteen minutes in, it still waits.
    expect(await expireSales(later(14 * MINUTE), shop)).toEqual({
      completed: 0,
      expired: 0,
    });
    expect(await expireSales(later(16 * MINUTE), shop)).toEqual({
      completed: 0,
      expired: 1,
    });
    expect(await stateOf(shop, record.saleId)).toEqual({
      holds: ["RELEASED 2000"],
      onHand: 5_000n,
      reserved: 0n,
      sale: "EXPIRED",
      tenders: ["QR ABANDONED", "CASH ABANDONED"],
    });
    // The cashier is told what to hand back, and the customer cannot pay.
    expect(await waiting(shop, record.saleId)).toMatchObject({
      expiresAt: null,
      giveBack: [{ amount: "4000", method: "CASH" }],
      state: "EXPIRED",
    });
    expect(code(await pay(made.payToken).expect(410))).toBe("SALE_EXPIRED");
    // Ended once.
    expect(await expireSales(later(60 * MINUTE), shop)).toEqual({
      completed: 0,
      expired: 0,
    });
    // The two pieces can be sold again.
    await created(shop, saleOf(shop, 5));
  });

  it("S5: waits for a payment in progress up to the hard cap, then ends, and keeps money that comes after for a person", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 5_000n });
    const record = saleOf(shop, 2);
    const made = await created(shop, record);
    await pay(made.payToken).expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    // With a payment live, the sale waits past its fifteen minutes.
    expect(await expireSales(later(16 * MINUTE), shop)).toEqual({
      completed: 0,
      expired: 0,
    });
    expect((await stateOf(shop, record.saleId)).sale).toBe("AWAITING_PAYMENT");
    // At the cap the provider is asked once more: still nothing.
    expect(await expireSales(later(31 * MINUTE), shop)).toEqual({
      completed: 0,
      expired: 1,
    });
    expect(await attemptOf(shop, record.saleId)).toMatchObject({
      failureCode: "EXPIRED",
      status: "FAILED",
    });
    expect(await stateOf(shop, record.saleId)).toMatchObject({
      holds: ["RELEASED 2000"],
      reserved: 0n,
      sale: "EXPIRED",
    });

    // Then the customer's approval arrives.
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    );
    expect((await attemptOf(shop, record.saleId)).status).toBe("SUCCEEDED");
    expect(await stateOf(shop, record.saleId)).toMatchObject({
      onHand: 5_000n,
      sale: "EXPIRED",
    });
    const exceptions = await withTenant(shop.businessId, (tx) =>
      tx.paymentException.findMany({
        select: { detail: true, kind: true },
        where: { saleId: record.saleId },
      }),
    );
    expect(exceptions).toEqual([
      {
        detail: { amount: "9000", saleStatus: "EXPIRED" },
        kind: "LATE_SUCCESS",
      },
    ]);
  });

  it("is completed, not expired, when the provider says at the cap that the customer did pay", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 5_000n });
    const record = saleOf(shop, 2);
    const made = await created(shop, record);
    await pay(made.payToken).expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    // Paid, and the event never arrived; the sweep was not running either.
    settleCharge(SECRET, attempt.requestReference, "succeeded");
    expect(await expireSales(later(31 * MINUTE), shop)).toEqual({
      completed: 1,
      expired: 0,
    });
    expect(await stateOf(shop, record.saleId)).toEqual({
      holds: ["CONVERTED 2000"],
      onHand: 3_000n,
      reserved: 0n,
      sale: "COMPLETED",
      tenders: ["QR CONFIRMED"],
    });
    expect(
      await withTenant(shop.businessId, (tx) => tx.paymentException.count()),
    ).toBe(0);
  });
});

describe("cancelling a sale that waits", () => {
  it("is refused while a payment is in progress, and frees everything once it is not", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 5_000n });
    const other = await createDemoShop(opsDb);
    const record = saleOf(shop, 2, {
      tenders: [
        { amount: "4000", id: newId(), method: "CASH", reference: null },
        { amount: "5000", id: newId(), method: "QR", reference: null },
      ],
    });
    const made = await created(shop, record);
    await pay(made.payToken).expect(202);
    // The customer may be approving it this second.
    expect(code(await cancel(shop, record.saleId).expect(409))).toBe(
      "ATTEMPT_IN_PROGRESS",
    );
    expect((await stateOf(shop, record.saleId)).sale).toBe("AWAITING_PAYMENT");
    // Another business's phone cannot see the sale at all.
    await cancel(other, record.saleId).expect(404);

    // The customer declines; the sweep hears of it.
    const attempt = await attemptOf(shop, record.saleId);
    settleCharge(SECRET, attempt.requestReference, "failed");
    await sweepAttempts(later(MINUTE), shop);
    await cancel(shop, record.saleId).expect(204);
    expect(await stateOf(shop, record.saleId)).toEqual({
      holds: ["RELEASED 2000"],
      onHand: 5_000n,
      reserved: 0n,
      sale: "CANCELLED",
      tenders: ["QR ABANDONED", "CASH ABANDONED"],
    });
    expect((await waiting(shop, record.saleId)).giveBack).toEqual([
      { amount: "4000", method: "CASH" },
    ]);
    // Cancelling again changes nothing; the customer can no longer pay.
    await cancel(shop, record.saleId).expect(204);
    expect(code(await pay(made.payToken).expect(410))).toBe("SALE_EXPIRED");

    // A sale that was paid is not cancelled: it is returned.
    const paid = saleOf(shop, 1);
    const second = await created(shop, paid);
    await pay(second.payToken, "0241234567").expect(202);
    await deliver(
      settleCharge(
        SECRET,
        (await attemptOf(shop, paid.saleId)).requestReference,
        "succeeded",
      ),
    );
    expect(code(await cancel(shop, paid.saleId).expect(409))).toBe(
      "SALE_NOT_PAYABLE",
    );
  });
});

describe("a made-to-order item paid by mobile money", () => {
  it("takes no hold, and uses up the recipe it was sold under once it is paid", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    const owner = (method: "post" | "put", path: string) =>
      request(app)
        [method](`/v1/businesses/${shop.businessId}${path}`)
        .set("Authorization", `Bearer ${shop.deviceToken}`)
        .set("X-App-Version", "1.0.0");
    const made = (
      await owner("post", "/products")
        .send({
          categoryId: null,
          kind: "RECIPE",
          name: `Milo drink ${newId().slice(-6)}`,
          tracksBatches: false,
          variants: [
            {
              baseUnit: "cup",
              name: null,
              units: [
                { barcode: null, factor: "1000", name: "cup", price: "6000" },
              ],
            },
          ],
        })
        .expect(201)
    ).body as { variants: { id: string; units: { id: string }[] }[] };
    const cup = made.variants[0]?.id ?? "";
    const recipe = (milo: string) =>
      owner("put", `/recipes/${cup}`)
        .send({ components: [{ quantity: milo, variantId: shop.variantId }] })
        .expect(200);
    // Two Milo a cup.
    await recipe("2000");

    const record = saleOf(shop, 1);
    const [line] = record.lines;
    if (!line) throw new Error("the sale has a line");
    Object.assign(line, {
      lineTotal: "6000",
      name: "Milo drink, cup",
      unitId: made.variants[0]?.units[0]?.id,
      unitPrice: "6000",
      variantId: cup,
    });
    Object.assign(record, {
      tenders: [{ amount: "6000", id: newId(), method: "QR", reference: null }],
      total: "6000",
    });
    const sold = await created(shop, record);
    // Nothing is held for it, and nothing has left the shelf.
    expect(await stateOf(shop, record.saleId)).toMatchObject({
      holds: [],
      onHand: 10_000n,
      reserved: 0n,
      sale: "AWAITING_PAYMENT",
    });
    // The recipe changes while the customer is paying.
    await recipe("5000");
    await pay(sold.payToken).expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));
    // It was sold under the first recipe: two Milo leave, not five.
    expect(await stateOf(shop, record.saleId)).toMatchObject({
      onHand: 8_000n,
      sale: "COMPLETED",
    });
    const kept = await withTenant(shop.businessId, (tx) =>
      tx.saleLine.findFirstOrThrow({
        include: { recipeVersion: true },
        where: { saleId: record.saleId },
      }),
    );
    expect(kept.recipeVersion?.number).toBe(1);
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.stockMovement.count({
          where: { sourceId: record.saleId, type: "RECIPE_CONSUMPTION" },
        }),
      ),
    ).toBe(1);
  });
});

describe("a customer known by the number they paid from", () => {
  it("makes the paying number the sale's customer, once a number", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    const customerOf = (saleId: string) =>
      withTenant(shop.businessId, async (tx) => {
        const sale = await tx.sale.findFirstOrThrow({ where: { id: saleId } });
        return sale.customerId
          ? tx.customer.findFirstOrThrow({ where: { id: sale.customerId } })
          : null;
      });
    const paid = async (msisdn: string) => {
      const record = saleOf(shop, 1);
      const sold = await created(shop, record);
      await pay(sold.payToken, msisdn).expect(202);
      const attempt = await attemptOf(shop, record.saleId);
      await deliver(
        settleCharge(SECRET, attempt.requestReference, "succeeded"),
      );
      return record.saleId;
    };
    const first = await paid("0241230067");
    // Until staff name them, they are called by their number.
    expect(await customerOf(first)).toMatchObject({
      name: "024 123 0067",
      phone: "+233241230067",
    });
    // The same number again is the same customer.
    const second = await paid("0241230067");
    expect((await customerOf(second))?.id).toBe((await customerOf(first))?.id);
    expect(await withTenant(shop.businessId, (tx) => tx.customer.count())).toBe(
      1,
    );
  });

  it("leaves a sale that already names its customer as it is", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    const customerId = newId();
    await withTenant(shop.businessId, (tx) =>
      tx.customer.create({
        data: {
          businessId: shop.businessId,
          id: customerId,
          name: "Ama Mensah",
          phone: "+233209990067",
        },
      }),
    );
    const record = saleOf(shop, 1, { customerId });
    const sold = await created(shop, record);
    await pay(sold.payToken, "0241230167").expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    await deliver(settleCharge(SECRET, attempt.requestReference, "succeeded"));
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({ where: { id: record.saleId } }),
    );
    expect(sale.customerId).toBe(customerId);
    // Someone else paid for Ama: the payer is not made a customer for it.
    expect(await withTenant(shop.businessId, (tx) => tx.customer.count())).toBe(
      1,
    );
  });
});

describe("the box a paying customer ticks", () => {
  it("opts the payer in when their payment is confirmed, and nobody who left it unticked", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    const paidBy = async (msisdn: string, optIn: boolean) => {
      const record = saleOf(shop, 1);
      const sold = await created(shop, record);
      await request(app)
        .post(`/v1/pay/${sold.payToken}/attempts`)
        .send({ msisdn, network: "MTN", ...(optIn ? { optIn: true } : {}) })
        .expect(202);
      const attempt = await attemptOf(shop, record.saleId);
      await deliver(
        settleCharge(SECRET, attempt.requestReference, "succeeded"),
      );
      // The same event again changes nothing.
      await deliver(
        settleCharge(SECRET, attempt.requestReference, "succeeded"),
      );
    };
    const standing = (phone: string) =>
      withTenant(shop.businessId, async (tx) => {
        const customer = await tx.customer.findFirstOrThrow({
          where: { phone },
        });
        const events = await tx.consentEvent.findMany({
          where: { customerId: customer.id },
        });
        return [
          customer.consent,
          ...events.map((one) => `${one.source} ${String(one.wordingVersion)}`),
        ];
      });
    await paidBy("0241230267", true);
    expect(await standing("+233241230267")).toEqual([
      "GRANTED",
      "PAYMENT_PAGE 1",
    ]);
    await paidBy("0241230367", false);
    expect(await standing("+233241230367")).toEqual(["NONE"]);
  });
});

describe("a receipt by SMS for a sale paid by mobile money (6.6)", () => {
  it("goes to whoever paid, once, however often the provider says so", async () => {
    const shop = await createDemoShop(opsDb, { onHand: 10_000n });
    await withTenant(shop.businessId, async (tx) => {
      await tx.businessSettings.upsert({
        create: { businessId: shop.businessId, receiptSms: true },
        update: { receiptSms: true },
        where: { businessId: shop.businessId },
      });
      await addCredits(tx, "GRANT", {
        businessId: shop.businessId,
        credits: 5n,
      });
    });
    const record = saleOf(shop, 2);
    const { payToken } = await created(shop, record);
    await pay(payToken, "0241234567").expect(202);
    const attempt = await attemptOf(shop, record.saleId);
    const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
    await deliver(event);
    await deliver(event);

    const kept = await withTenant(shop.businessId, async (tx) => ({
      account: await tx.smsCreditAccount.findUniqueOrThrow({
        where: { businessId: shop.businessId },
      }),
      receipt: await tx.receipt.findFirstOrThrow({
        where: { saleId: record.saleId },
      }),
      texts: await tx.smsMessage.findMany({
        where: { businessId: shop.businessId },
      }),
    }));
    expect(kept.receipt.sms).toBe("QUEUED");
    expect(kept.texts).toHaveLength(1);
    expect(kept.texts[0]).toMatchObject({
      kind: "RECEIPT",
      to: "+233241234567",
    });
    expect(kept.texts[0]?.body).toContain(`/r/${kept.receipt.token}`);
    expect(kept.account.balance).toBe(4n);
    const page = (
      await request(app).get(`/v1/receipts/${kept.receipt.token}`).expect(200)
    ).body as { phone: null | string };
    expect(page.phone).toBe("024 *** 4567");
  });
});
