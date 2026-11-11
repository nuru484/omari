import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  heldCharge,
  memoryProvider,
  recordSettlement,
  settleCharge,
} from "./infra/memory-provider";
import { onPlan } from "../../../test/shop";
import { PLATFORM_PAYEE } from "./platform-charge";
import { reconcile } from "./reconcile.usecase";
import { openCustomerSale } from "./shop-code.usecase";
import { startAttempt } from "./start-attempt.usecase";

// A provider whose records cannot be read, when a test says so.
const broken = vi.hoisted(() => ({ now: false }));
vi.mock("./infra/providers", async (original) => {
  const actual = await original<typeof import("./infra/providers")>();
  return {
    ...actual,
    collectionProvider: () => {
      const provider = actual.collectionProvider();
      return broken.now
        ? {
            ...provider,
            listTransactions: () => {
              throw new Error("the provider's report is unavailable");
            },
          }
        : provider;
    },
  };
});

/*
 * Reconciliation (design 7.15, build plan 4.8, scenario S14): what a run
 * does with each thing it can find between Omari's payments, the
 * provider's own records and what the provider has paid out. The memory
 * provider plays the provider; each test plays what the provider did.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const later = (ms: number) => new Date(Date.now() + ms);
const run = (shop: DemoShop, now?: Date) =>
  reconcile({ only: shop, trigger: "ON_DEMAND", ...(now ? { now } : {}) });

/** The provider's event, delivered as a provider delivers it. */
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);

/**
 * A customer pays the shop an amount. `heard` is whether Omari was told
 * what became of it: a provider's event can be lost.
 */
async function payment(
  shop: DemoShop,
  amount: bigint,
  outcome: "failed" | "pending" | "succeeded" = "succeeded",
  heard = true,
) {
  const { payToken, saleId } = await openCustomerSale(
    shop.businessId,
    shop.branchId,
    amount,
  );
  await startAttempt(
    payToken,
    {
      // Ending 67: the memory provider scripts some endings, never this one.
      msisdn: `+23324${String(randomInt(100_000)).padStart(5, "0")}67`,
      network: "MTN",
    },
    "QR_STATIC",
  );
  const made = await attemptOf(shop, saleId);
  if (outcome !== "pending") {
    const event = settleCharge(SECRET, made.requestReference, outcome);
    if (heard) await deliver(event);
  }
  return { reference: made.requestReference, saleId };
}

const attemptOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({ where: { tender: { saleId } } }),
  );
const saleOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.sale.findFirstOrThrow({ where: { id: saleId } }),
  );
const exceptionsOf = (shop: DemoShop) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentException.findMany({ orderBy: { id: "asc" } }),
  );
const itemsOf = async (runId: string) =>
  (
    await opsDb.reconciliationItem.findMany({
      orderBy: { id: "asc" },
      where: { runId },
    })
  ).map((item) => item.finding);
const payeeOf = async (shop: DemoShop) =>
  (
    await opsDb.settlementAccount.findFirstOrThrow({
      where: { businessId: shop.businessId, status: "ACTIVE" },
    })
  ).providerPayeeCode ?? "";

describe("what the provider says of a payment", () => {
  it("completes a sale whose payment the provider has and Omari never heard of", async () => {
    const shop = await createDemoShop(opsDb);
    const paid = await payment(shop, 2500n, "succeeded", false);
    const failed = await payment(shop, 1500n, "failed", false);
    expect((await attemptOf(shop, paid.saleId)).status).toBe("PENDING");

    const first = await run(shop);
    expect(first).toMatchObject({
      counts: { applied: 2, exceptions: 0, transactions: expect.any(Number) },
      status: "COMPLETED",
    });
    expect(await attemptOf(shop, paid.saleId)).toMatchObject({
      confirmedVia: "RECONCILIATION",
      status: "SUCCEEDED",
    });
    expect((await saleOf(shop, paid.saleId)).status).toBe("COMPLETED");
    expect((await attemptOf(shop, failed.saleId)).status).toBe("FAILED");
    expect((await itemsOf(first.runId)).sort()).toEqual([
      "APPLIED_FAILURE",
      "APPLIED_SUCCESS",
    ]);
    const kept = await opsDb.reconciliationRun.findUniqueOrThrow({
      where: { id: first.runId },
    });
    expect(kept).toMatchObject({ status: "COMPLETED", trigger: "ON_DEMAND" });
    expect(kept.finishedAt).not.toBeNull();

    // The same records read again change nothing.
    const second = await run(shop);
    expect(second.counts).toMatchObject({ applied: 0, exceptions: 0 });
    expect(await itemsOf(second.runId)).toEqual([]);
  });

  it("never completes a sale on an amount that differs (INV-12)", async () => {
    const shop = await createDemoShop(opsDb);
    const { reference, saleId } = await payment(shop, 9000n, "pending");
    // The provider took GHS 80.00 of the GHS 90.00, and its event was lost.
    settleCharge(SECRET, reference, "succeeded");
    const held = heldCharge(reference);
    if (held) held.amountMinor = 8000n;

    const done = await run(shop);
    expect(done.counts).toMatchObject({ applied: 1, exceptions: 1 });
    expect((await attemptOf(shop, saleId)).status).toBe("SUCCEEDED");
    expect((await saleOf(shop, saleId)).status).toBe("AWAITING_PAYMENT");
    expect(await exceptionsOf(shop)).toMatchObject([
      {
        detail: { asked: "9000", confirmed: "8000" },
        kind: "AMOUNT_MISMATCH",
        status: "OPEN",
      },
    ]);
    expect((await run(shop)).counts.exceptions).toBe(0);
    expect(await exceptionsOf(shop)).toHaveLength(1);
  });

  it("keeps a payment the provider took that Omari never asked for", async () => {
    const shop = await createDemoShop(opsDb);
    const reference = `omr_stranger_${String(randomInt(10 ** 9))}`;
    await memoryProvider(SECRET).charge({
      amountMinor: 4200n,
      description: "not ours",
      msisdn: "+233241110011",
      network: "MTN",
      notifyUrl: "http://127.0.0.1:9/none",
      payeeCode: await payeeOf(shop),
      platformFeeMinor: 0n,
      reference,
    });
    settleCharge(SECRET, reference, "succeeded");

    const done = await run(shop);
    expect(done.counts).toMatchObject({ exceptions: 1, orphans: 1 });
    expect(await itemsOf(done.runId)).toEqual(["ORPHAN_PROVIDER_TXN"]);
    expect(await exceptionsOf(shop)).toMatchObject([
      {
        attemptId: null,
        detail: { amount: "4200", reference },
        kind: "ORPHAN_PROVIDER_TXN",
      },
    ]);
    // Seen again by the next run, raised and counted once.
    expect((await run(shop)).counts).toMatchObject({
      exceptions: 0,
      orphans: 0,
    });
    expect(await exceptionsOf(shop)).toHaveLength(1);
  });

  it("asks a person about a payment nobody has answered for a day", async () => {
    const shop = await createDemoShop(opsDb);
    const { saleId } = await payment(shop, 3000n, "pending");
    expect((await run(shop, later(23 * HOUR))).counts.exceptions).toBe(0);
    const done = await run(shop, later(25 * HOUR));
    expect(await itemsOf(done.runId)).toEqual(["UNRESOLVED_PENDING"]);
    const { id } = await attemptOf(shop, saleId);
    expect(await exceptionsOf(shop)).toMatchObject([
      { attemptId: id, kind: "UNRESOLVED_PENDING" },
    ]);
    expect((await run(shop, later(26 * HOUR))).counts.exceptions).toBe(0);
  });
});

describe("what the provider has paid out", () => {
  it("marks payments paid out as far as the money goes, and flags the rest (S14)", async () => {
    const shop = await createDemoShop(opsDb);
    const payee = await payeeOf(shop);
    const paid = [];
    for (let n = 0; n < 5; n++) paid.push(await payment(shop, 10_000n));
    const nets = [];
    for (const one of paid) {
      const attempt = await attemptOf(shop, one.saleId);
      expect(attempt).toMatchObject({
        settledAt: null,
        settlementStatus: "UNSETTLED",
        status: "SUCCEEDED",
      });
      nets.push(attempt.netAmount ?? 0n);
    }
    const [net = 0n] = nets;
    expect(net).toBeGreaterThan(0n);
    expect(net).toBeLessThan(10_000n);
    // The provider pays for four and a half of the five.
    const short = recordSettlement({
      amountMinor: net * 4n + net / 2n,
      payeeCode: payee,
      references: paid.map((one) => one.reference),
    });

    const done = await run(shop);
    expect(done.counts).toMatchObject({
      exceptions: 1,
      mismatched: 1,
      settled: 4,
      settlements: expect.any(Number),
    });
    const after = [];
    for (const one of paid) after.push(await attemptOf(shop, one.saleId));
    expect(after.map((attempt) => attempt.settlementStatus)).toEqual([
      "SETTLED",
      "SETTLED",
      "SETTLED",
      "SETTLED",
      "MISMATCH",
    ]);
    expect(after[0]?.settledAt).toEqual(short.at);
    expect(after[4]?.settledAt).toBeNull();
    // Paid is paid, whatever became of the payout.
    for (const one of paid)
      expect((await saleOf(shop, one.saleId)).status).toBe("COMPLETED");
    const batches = () =>
      withTenant(shop.businessId, (tx) =>
        tx.settlementBatch.findMany({
          include: { items: true },
          orderBy: { id: "asc" },
        }),
      );
    expect(await batches()).toMatchObject([
      {
        amount: net * 4n + net / 2n,
        expected: net * 5n,
        providerBatchId: short.id,
      },
    ]);
    expect((await batches())[0]?.items).toHaveLength(4);
    expect(await exceptionsOf(shop)).toMatchObject([
      {
        attemptId: after[4]?.id,
        detail: { batch: short.id, due: net.toString() },
        kind: "SETTLEMENT_MISMATCH",
        status: "OPEN",
      },
    ]);
    expect((await itemsOf(done.runId)).sort()).toEqual([
      "PAYOUT_SHORT",
      "SETTLEMENT_MISMATCH",
    ]);

    // Read again, the payout is not imported twice.
    expect((await run(shop)).counts).toMatchObject({
      exceptions: 0,
      mismatched: 0,
      settled: 0,
    });
    expect(await batches()).toHaveLength(1);

    // The rest arrives in a later payout: paid out, and its exception closed.
    recordSettlement({
      amountMinor: net,
      payeeCode: payee,
      references: [paid[4]?.reference ?? ""],
    });
    const rest = await run(shop);
    expect(rest.counts).toMatchObject({ settled: 1 });
    expect(await itemsOf(rest.runId)).toEqual(["PAYOUT_MATCHED"]);
    expect(
      (await attemptOf(shop, paid[4]?.saleId ?? "")).settlementStatus,
    ).toBe("SETTLED");
    expect(await exceptionsOf(shop)).toMatchObject([
      { resolution: "PAID_OUT_LATER", status: "RESOLVED" },
    ]);
  });

  it("flags a payment whose payout has not come by its due date", async () => {
    const shop = await createDemoShop(opsDb);
    const { saleId } = await payment(shop, 5000n);
    expect((await run(shop, later(DAY))).counts.mismatched).toBe(0);
    const done = await run(shop, later(3 * DAY));
    expect(done.counts).toMatchObject({ exceptions: 1, mismatched: 1 });
    expect((await attemptOf(shop, saleId)).settlementStatus).toBe("MISMATCH");
    expect(await exceptionsOf(shop)).toMatchObject([
      { detail: { missing: true }, kind: "SETTLEMENT_MISMATCH" },
    ]);
    expect((await saleOf(shop, saleId)).status).toBe("COMPLETED");
    expect((await run(shop, later(4 * DAY))).counts.mismatched).toBe(0);
  });

  it("flags a payout of more than its payments come to", async () => {
    const shop = await createDemoShop(opsDb);
    const one = await payment(shop, 5000n);
    const net = (await attemptOf(shop, one.saleId)).netAmount ?? 0n;
    const over = recordSettlement({
      amountMinor: net + 700n,
      payeeCode: await payeeOf(shop),
      references: [one.reference, "omr_never_ours"],
    });
    const done = await run(shop);
    expect(done.counts).toMatchObject({ exceptions: 1, settled: 1 });
    expect(await itemsOf(done.runId)).toEqual(["PAYOUT_OVER"]);
    expect(await exceptionsOf(shop)).toMatchObject([
      {
        attemptId: null,
        detail: { reference: over.id, unknown: ["omr_never_ours"] },
        kind: "SETTLEMENT_MISMATCH",
      },
    ]);
  });
});

describe("a run", () => {
  it("fails loudly when the provider's records cannot be read, and changes nothing", async () => {
    const shop = await createDemoShop(opsDb);
    const lost = await payment(shop, 2500n, "succeeded", false);
    broken.now = true;
    const failed = await run(shop).finally(() => {
      broken.now = false;
    });
    expect(failed.status).toBe("FAILED");
    expect(
      await opsDb.reconciliationRun.findUniqueOrThrow({
        where: { id: failed.runId },
      }),
    ).toMatchObject({
      error: "the provider's report is unavailable",
      status: "FAILED",
    });
    expect((await attemptOf(shop, lost.saleId)).status).toBe("PENDING");
    // The next run reads the same days and covers the gap.
    expect((await run(shop)).counts.applied).toBe(1);
  });

  it("keeps its records out of reach of anything working inside a business", async () => {
    const shop = await createDemoShop(opsDb);
    await expect(
      withTenant(shop.businessId, (tx) => tx.reconciliationRun.findMany()),
    ).rejects.toThrow();
    await expect(
      withTenant(shop.businessId, (tx) => tx.reconciliationItem.findMany()),
    ).rejects.toThrow();
  });
});

describe("payouts to Omari's own account (build plan 8.3)", () => {
  it("are checked against Omari's fees on the payments they name, kept once, and a short one flagged", async () => {
    const shop = await createDemoShop(opsDb);
    await onPlan(shop.businessId, { feeBasisPoints: 200 });
    const paid = [await payment(shop, 10_000n), await payment(shop, 5_000n)];
    // Omari's 2% of GHS 100.00 and of GHS 50.00.
    const exact = recordSettlement({
      amountMinor: 300n,
      payeeCode: PLATFORM_PAYEE,
      references: paid.map((one) => one.reference),
    });

    const first = await run(shop);
    expect(await itemsOf(first.runId)).toEqual(["OMARI_PAYOUT_MATCHED"]);
    expect(
      await opsDb.platformPayout.findUniqueOrThrow({
        where: {
          provider_providerBatchId: {
            provider: "memory",
            providerBatchId: exact.id,
          },
        },
      }),
    ).toMatchObject({ amount: 300n, expected: 300n, payments: 2 });

    // A payout that falls short is said; the one already kept is not read again.
    recordSettlement({
      amountMinor: 150n,
      payeeCode: PLATFORM_PAYEE,
      references: [paid[0]?.reference ?? ""],
    });
    const second = await run(shop);
    expect(await itemsOf(second.runId)).toEqual(["OMARI_PAYOUT_SHORT"]);
  });
});
