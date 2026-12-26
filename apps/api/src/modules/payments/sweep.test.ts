import { type DigitalSaleWire, newId } from "@omari/core";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { settleCharge, signedEvent } from "./infra/memory-provider";
import { reprocessEvents } from "./receive-event.usecase";
import { sweepAttempts } from "./sweep.usecase";

/*
 * What follows an attempt until it is final (design 7.11, build plan 4.3):
 * the status sweep, events that arrive late, twice or wrong, and the
 * exceptions kept for a person. Scenarios S3 to S6, and INV-5, 7, 12, 13.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const SECOND = 1000;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

let counter = 0;
/** A digital sale of two Milo, GHS 90.00, not yet paid. */
async function sale(shop: DemoShop) {
  counter++;
  const record: DigitalSaleWire = {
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
    number: `K7-${String(900_000 + counter)}`,
    saleId: newId(),
    tenders: [{ amount: "9000", id: newId(), method: "QR" }],
    total: "9000",
  };
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send(record)
    .expect(201);
  return {
    payToken: (created.body as { payToken: string }).payToken,
    saleId: record.saleId,
  };
}

const pay = (payToken: string, msisdn: string) =>
  request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn, network: "MTN" });

const attempts = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findMany({
      orderBy: { initiatedAt: "asc" },
      where: { tender: { saleId } },
    }),
  );
const lastAttempt = async (shop: DemoShop, saleId: string) => {
  const last = (await attempts(shop, saleId)).at(-1);
  if (!last) throw new Error("no attempt");
  return last;
};
const stateOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, async (tx) => ({
    exceptions: (
      await tx.paymentException.findMany({
        orderBy: { createdAt: "asc" },
        select: { kind: true },
        where: { saleId },
      })
    ).map((row) => row.kind),
    movements: await tx.stockMovement.count({ where: { sourceId: saleId } }),
    onHand: (
      await tx.stockPosition.findFirstOrThrow({
        where: { variantId: shop.variantId },
      })
    ).onHand,
    sale: (await tx.sale.findFirstOrThrow({ where: { id: saleId } })).status,
  }));
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);
const later = (ms: number) => new Date(Date.now() + ms);

describe("the status sweep (S4)", () => {
  it("asks about an unanswered charge the provider did take, and completes the sale when it is paid", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await sale(shop);
    await pay(payToken, "0241234505").expect(202);
    const made = await lastAttempt(shop, saleId);
    expect(made.status).toBe("UNKNOWN");

    // Not due yet: nothing is asked.
    expect(await sweepAttempts(new Date(), shop)).toEqual({
      asked: 0,
      moved: 0,
      stale: 0,
    });
    // Thirty seconds on, the provider says it is waiting for the customer.
    expect(await sweepAttempts(later(31 * SECOND), shop)).toEqual({
      asked: 1,
      moved: 1,
      stale: 0,
    });
    expect(await lastAttempt(shop, saleId)).toMatchObject({
      checks: 1,
      status: "PENDING",
    });
    // Asked again only once the wait has passed, and it grows: 60 seconds.
    expect((await sweepAttempts(later(60 * SECOND), shop)).asked).toBe(0);
    expect((await sweepAttempts(later(95 * SECOND), shop)).asked).toBe(1);
    expect((await lastAttempt(shop, saleId)).checks).toBe(2);

    // The customer approves, and the event never reaches Omari.
    settleCharge(SECRET, made.requestReference, "succeeded");
    expect(await sweepAttempts(later(10 * 60 * SECOND), shop)).toMatchObject({
      asked: 1,
      moved: 1,
    });
    expect(await lastAttempt(shop, saleId)).toMatchObject({
      confirmedVia: "STATUS_QUERY",
      netAmount: 8824n,
      nextCheckAt: null,
      providerFee: 176n,
      status: "SUCCEEDED",
    });
    expect(await stateOf(shop, saleId)).toEqual({
      exceptions: [],
      movements: 1,
      onHand: 18_000n,
      sale: "COMPLETED",
    });
    // Final: never asked about again.
    expect((await sweepAttempts(later(24 * 3600 * SECOND), shop)).asked).toBe(
      0,
    );
  });

  it("fails an attempt the provider never had, and only then lets the customer try again, on a new reference", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await sale(shop);
    await pay(payToken, "0241234502").expect(202);
    const first = await lastAttempt(shop, saleId);
    expect(first.status).toBe("UNKNOWN");
    // While nobody knows, no second charge.
    expect(
      ((await pay(payToken, "0241234567")).body as { code: string }).code,
    ).toBe("ATTEMPT_IN_PROGRESS");

    await sweepAttempts(later(31 * SECOND), shop);
    expect(await lastAttempt(shop, saleId)).toMatchObject({
      failureCode: "NOT_FOUND",
      status: "FAILED",
    });
    await pay(payToken, "0241234567").expect(202);
    const [, second] = await attempts(shop, saleId);
    expect(second?.requestReference).not.toBe(first.requestReference);
    expect(second?.status).toBe("PENDING");
  });

  it("calls an attempt nobody answered for a minute unknown, and leaves it be when the provider cannot be asked", async () => {
    const shop = await createDemoShop(opsDb);
    const { saleId } = await sale(shop);
    const wallet = await opsDb.settlementAccount.findFirstOrThrow({
      where: { businessId: shop.businessId },
    });
    // The process died between writing the attempt and calling the provider.
    const id = newId();
    await withTenant(shop.businessId, async (tx) => {
      const tender = await tx.saleTender.findFirstOrThrow({
        where: { saleId },
      });
      await tx.paymentAttempt.create({
        data: {
          amount: 9000n,
          businessId: shop.businessId,
          channel: "QR_DYNAMIC",
          id,
          initiatedAt: new Date(Date.now() - 2 * 60 * SECOND),
          payerMsisdn: "+233241234567",
          payerNetwork: "MTN",
          provider: "memory",
          providerPayeeCode: wallet.providerPayeeCode,
          requestReference: `omr_${id}`,
          settlementAccountId: wallet.id,
          tenderId: tender.id,
        },
      });
    });
    // Unknown at once, and asked about in the same round. This provider was
    // never sent the charge, so it cannot say: nothing else changes.
    expect(await sweepAttempts(new Date(), shop)).toEqual({
      asked: 1,
      moved: 0,
      stale: 1,
    });
    expect(await lastAttempt(shop, saleId)).toMatchObject({
      checks: 1,
      status: "UNKNOWN",
    });
  });
});

describe("money that arrives late, wrong or twice", () => {
  it("S5: a success after the sale's time ran out is kept for a person, never completed and never dropped", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await sale(shop);
    await pay(payToken, "0241234507").expect(202);
    const attempt = await lastAttempt(shop, saleId);
    // The sale's time runs out; the provider, asked, says the charge failed.
    await withTenant(shop.businessId, (tx) =>
      tx.sale.updateMany({
        data: { expiresAt: new Date(Date.now() - SECOND) },
        where: { id: saleId },
      }),
    );
    settleCharge(SECRET, attempt.requestReference, "failed");
    await sweepAttempts(later(31 * SECOND), shop);
    expect((await lastAttempt(shop, saleId)).status).toBe("FAILED");

    // Then the provider says the money moved after all.
    const late = signedEvent(SECRET, {
      amount: 9000n,
      kind: "charge.success",
      reference: attempt.requestReference,
    });
    await deliver(late);
    expect((await lastAttempt(shop, saleId)).status).toBe("SUCCEEDED");
    const after = await stateOf(shop, saleId);
    expect(after).toEqual({
      exceptions: ["LATE_SUCCESS"],
      movements: 0,
      onHand: 20_000n,
      sale: "AWAITING_PAYMENT",
    });
    // Said again, under the same id and a new one: still one exception (S3).
    await deliver(late);
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    );
    expect(await stateOf(shop, saleId)).toEqual(after);
    const stored = await opsDb.providerEvent.findMany({
      orderBy: { receivedAt: "asc" },
      select: { processingError: true },
      where: { reference: attempt.requestReference },
    });
    expect(stored.map((row) => row.processingError)).toEqual([
      "LATE_SUCCESS",
      null,
    ]);
  });

  it("S6: a confirmation for another amount raises an exception with both amounts, and nothing completes the sale after", async () => {
    const shop = await createDemoShop(opsDb);
    const { saleId } = await sale(shop);
    const made = await sale(shop);
    await pay(made.payToken, "0241234506").expect(202);
    const attempt = await lastAttempt(shop, made.saleId);
    await deliver(
      settleCharge(SECRET, attempt.requestReference, "succeeded", 8000n),
    );
    expect(await stateOf(shop, made.saleId)).toEqual({
      exceptions: ["AMOUNT_MISMATCH"],
      movements: 0,
      onHand: 20_000n,
      sale: "AWAITING_PAYMENT",
    });
    const exception = await withTenant(shop.businessId, (tx) =>
      tx.paymentException.findFirstOrThrow({ where: { saleId: made.saleId } }),
    );
    expect(exception).toMatchObject({
      attemptId: attempt.id,
      detail: { asked: "9000", confirmed: "8000", currency: "GHS" },
      status: "OPEN",
    });
    // The right amount, said afterwards, changes nothing: the attempt is
    // already final, and the cashier never sees Paid (INV-12).
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      }),
    );
    expect((await stateOf(shop, made.saleId)).sale).toBe("AWAITING_PAYMENT");
    // Its untouched neighbour is still simply unpaid.
    expect((await stateOf(shop, saleId)).sale).toBe("AWAITING_PAYMENT");

    // What was found is written once; resolving it is the only change.
    const asOwnerRole = (sql: string) =>
      ownerDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
        await tx.$executeRawUnsafe(sql);
      });
    await expect(
      asOwnerRole(
        `UPDATE payment_exception SET kind = 'LATE_SUCCESS' WHERE id = '${exception.id}'`,
      ),
    ).rejects.toThrow(/found cannot change/);
    await asOwnerRole(
      `UPDATE payment_exception SET status = 'RESOLVED', resolution = 'REFUNDED', resolved_at = now() WHERE id = '${exception.id}'`,
    );
    await expect(
      asOwnerRole(
        `UPDATE payment_exception SET status = 'OPEN' WHERE id = '${exception.id}'`,
      ),
    ).rejects.toThrow(/already resolved/);
  });

  it("keeps a second payment for one sale for a person: the sale completes once", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await sale(shop);
    // The first try: no answer, and the provider says it never had it.
    await pay(payToken, "0241234502").expect(202);
    const first = await lastAttempt(shop, saleId);
    await sweepAttempts(later(31 * SECOND), shop);
    // The customer tries again and pays.
    await pay(payToken, "0241234567").expect(202);
    const second = await lastAttempt(shop, saleId);
    await deliver(settleCharge(SECRET, second.requestReference, "succeeded"));
    expect((await stateOf(shop, saleId)).sale).toBe("COMPLETED");
    // And then the provider reports the first one paid too.
    await deliver(
      signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: first.requestReference,
      }),
    );
    expect(await stateOf(shop, saleId)).toEqual({
      exceptions: ["DUPLICATE_PAYMENT"],
      movements: 1,
      onHand: 18_000n,
      sale: "COMPLETED",
    });
    expect(
      (await attempts(shop, saleId)).map((attempt) => attempt.status),
    ).toEqual(["SUCCEEDED", "SUCCEEDED"]);
  });
});

describe("an event whose processing did not finish", () => {
  it("is tried again from what was stored, and counts its tries", async () => {
    const shop = await createDemoShop(opsDb);
    const { payToken, saleId } = await sale(shop);
    await pay(payToken, "0241234567").expect(202);
    const attempt = await lastAttempt(shop, saleId);
    // Stored a minute ago, and the process died before acting on it.
    const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
    const [good, junk] = [newId(), newId()];
    await appDb.providerEvent.createMany({
      data: [
        {
          eventId: `evt_${good}`,
          id: good,
          kind: "charge.success",
          provider: "memory",
          rawBody: event.body,
          receivedAt: new Date(Date.now() - 60 * SECOND),
          reference: attempt.requestReference,
          signatureValid: true,
        },
        {
          eventId: `evt_${junk}`,
          id: junk,
          provider: "memory",
          rawBody: "{}",
          receivedAt: new Date(Date.now() - 60 * SECOND),
          signatureValid: true,
        },
      ],
    });
    await reprocessEvents();
    expect((await stateOf(shop, saleId)).sale).toBe("COMPLETED");
    const stored = await appDb.providerEvent.findMany({
      orderBy: { id: "asc" },
      select: { attempts: true, id: true, processingError: true },
      where: { id: { in: [good, junk] } },
    });
    expect(stored).toEqual(
      [
        { attempts: 1, id: good, processingError: null },
        { attempts: 1, id: junk, processingError: "UNREADABLE" },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(
      await appDb.providerEvent.count({
        where: { id: { in: [good, junk] }, processedAt: null },
      }),
    ).toBe(0);
  });
});

describe("INV-5: one sale, one completion, one set of movements", () => {
  it("holds in the database under random orders of events, repeats and sweeps", async () => {
    const random = (seed: number) => () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const outcomes = new Set<string>();
    for (let run = 1; run <= 16; run++) {
      const next = random(run * 7919);
      const shop = await createDemoShop(opsDb);
      const { payToken, saleId } = await sale(shop);
      await pay(payToken, next() < 0.5 ? "0241234567" : "0241234505").expect(
        202,
      );
      const attempt = await lastAttempt(shop, saleId);
      const paid = signedEvent(SECRET, {
        amount: 9000n,
        kind: "charge.success",
        reference: attempt.requestReference,
      });
      let clock = 0;
      const steps = 2 + Math.floor(next() * 6);
      for (let step = 0; step < steps; step++) {
        const roll = next();
        if (roll < 0.3) await deliver(paid);
        else if (roll < 0.5)
          await deliver(
            signedEvent(SECRET, {
              amount: 9000n,
              kind: "charge.success",
              reference: attempt.requestReference,
            }),
          );
        else if (roll < 0.65)
          await deliver(
            signedEvent(SECRET, {
              amount: 9000n,
              kind: "charge.failed",
              reference: attempt.requestReference,
            }),
          );
        else if (roll < 0.8)
          settleCharge(
            SECRET,
            attempt.requestReference,
            next() < 0.7 ? "succeeded" : "failed",
          );
        else {
          clock += 3 * 3600 * SECOND;
          await sweepAttempts(later(clock), shop);
        }
      }
      // And both at once, to finish.
      await Promise.all([deliver(paid), deliver(paid)]);

      const state = await stateOf(shop, saleId);
      const [only, ...more] = await attempts(shop, saleId);
      expect(more).toEqual([]);
      // The money moved (the last word was a success). Either the sale was
      // completed, exactly once, with one movement of the two pieces; or
      // the money came after the sale's time ran out (the sweep's clock
      // runs hours ahead), and it is kept for a person with nothing moved.
      // Never both, never neither, never twice.
      expect([run, only?.status]).toEqual([run, "SUCCEEDED"]);
      const completed = {
        exceptions: [],
        movements: 1,
        onHand: 18_000n,
        sale: "COMPLETED",
      };
      const keptForAPerson = {
        exceptions: ["LATE_SUCCESS"],
        movements: 0,
        onHand: 20_000n,
        sale: "AWAITING_PAYMENT",
      };
      expect([run, [completed, keptForAPerson]]).toEqual([
        run,
        expect.arrayContaining([state]),
      ]);
      outcomes.add(state.sale);
    }
    // The orders played reach both endings.
    expect([...outcomes].sort()).toEqual(["AWAITING_PAYMENT", "COMPLETED"]);
  });
});

describe("INV-7: only the payments module marks an attempt succeeded", () => {
  const SRC = join(__dirname, "../..");
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sources(join(dir, entry.name))
        : entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
          ? [join(dir, entry.name)]
          : [],
    );

  it("writes attempts nowhere else, and changes a made attempt in one function only", () => {
    const writes =
      /paymentAttempt\s*\.\s*(update|updateMany|upsert|create|createMany|delete|deleteMany)\b|payment_attempt\s+SET/;
    const writers = sources(SRC)
      .filter((file) => writes.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(SRC.length + 1))
      .sort();
    expect(writers).toEqual([
      // Sets the outcome of every signal, SUCCEEDED included.
      "modules/payments/apply-signal.usecase.ts",
      // Marks a payout a person settled with the provider.
      "modules/payments/exceptions.usecase.ts",
      // Marks a paid attempt paid out or not, and fills in the provider's fee.
      "modules/payments/reconcile.usecase.ts",
      // Makes the attempt, then records the provider's first answer.
      "modules/payments/start-attempt.usecase.ts",
      // Only says the customer's code was taken.
      "modules/payments/submit-code.usecase.ts",
      // Only schedules the next status query.
      "modules/payments/sweep.usecase.ts",
    ]);
    // Of those, only applying a signal can name the status at all.
    for (const file of [
      "modules/payments/start-attempt.usecase.ts",
      "modules/payments/submit-code.usecase.ts",
      "modules/payments/sweep.usecase.ts",
    ])
      expect(readFileSync(join(SRC, file), "utf8")).not.toContain("SUCCEEDED");
    // Reconciliation reads the status and never sets it: whether a payment
    // was paid out is another fact (design 7.15).
    for (const file of ["reconcile", "exceptions"]) {
      const source = readFileSync(
        join(SRC, `modules/payments/${file}.usecase.ts`),
        "utf8",
      );
      const changes = [
        ...source.matchAll(
          /paymentAttempt\s*\.\s*updateMany\(\{\s*data:\s*\{([^}]*)\}/g,
        ),
      ].map((match) => match[1] ?? "");
      expect(changes.length).toBeGreaterThan(0);
      for (const data of changes) expect(data).not.toMatch(/\bstatus\s*:/);
    }
    // And nothing outside the module can reach it.
    expect(
      readFileSync(join(SRC, "modules/payments/index.ts"), "utf8"),
    ).not.toContain("applySignal");
  });
});
