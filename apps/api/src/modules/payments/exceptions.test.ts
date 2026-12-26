import {
  type DigitalSaleRecordWire,
  newId,
  type PaymentIssueView,
  type PayoutRow,
  type PayoutsPending,
  type PayoutView,
  type SaleView,
} from "@omari/core";
import { randomInt } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { caller, signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { expireSales } from "./expire-sales.usecase";
import { closeException, refundThroughProvider } from "./exceptions.usecase";
import {
  heldCharge,
  recordSettlement,
  refundSent,
  settleCharge,
} from "./infra/memory-provider";
import { reconcile } from "./reconcile.usecase";
import { sweepAttempts } from "./sweep.usecase";

/*
 * Payment issues and payouts as the business meets them (design 7.15,
 * build plan 4.9, scenario S5): a payment that came late is the
 * business's to decide, once, either way; and being paid is never shown
 * as being paid out.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";
const SECOND = 1000;
const DAY = 24 * 3600 * SECOND;

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const later = (ms: number) => new Date(Date.now() + ms);
const ownerOf = (shop: DemoShop) =>
  caller(app, {
    Authorization: `Bearer ${shop.deviceToken}`,
    "X-App-Version": "1.0.0",
  });
const deliver = (event: { body: string; signature: string }) =>
  request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);

let counter = 0;
/** Two Milo for GHS 90.00 waiting for mobile money, with `cash` of it paid at the counter. */
async function saleAtCounter(shop: DemoShop, cash = 0n) {
  counter++;
  const record: DigitalSaleRecordWire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "2000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "9000",
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `X7-${String(300_000 + counter)}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [
      ...(cash > 0n
        ? [
            {
              amount: cash.toString(),
              id: newId(),
              method: "CASH" as const,
              reference: null,
            },
          ]
        : []),
      {
        amount: (9000n - cash).toString(),
        id: newId(),
        method: "QR",
        reference: null,
      },
    ],
    total: "9000",
  };
  const created = await ownerOf(shop)
    .post("/sales/digital", record)
    .expect(201);
  const { payToken } = created.body as { payToken: string };
  // Ending 67: the memory provider scripts some endings, never this one.
  await request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({
      msisdn: `024${String(randomInt(100_000)).padStart(5, "0")}67`,
      network: "MTN",
    })
    .expect(202);
  const attempt = await withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      where: { tender: { saleId: record.saleId } },
    }),
  );
  return {
    number: record.number,
    reference: attempt.requestReference,
    saleId: record.saleId,
  };
}

/** A sale that ran out of time unpaid, and was then paid after all (S5). */
async function paidLate(shop: DemoShop, cash = 0n) {
  const sale = await saleAtCounter(shop, cash);
  await withTenant(shop.businessId, (tx) =>
    tx.sale.updateMany({
      data: { expiresAt: new Date(Date.now() - SECOND) },
      where: { id: sale.saleId },
    }),
  );
  settleCharge(SECRET, sale.reference, "failed");
  await sweepAttempts(later(31 * SECOND), shop);
  await expireSales(new Date(), shop);
  await deliver(settleCharge(SECRET, sale.reference, "succeeded"));
  return sale;
}

/** A sale paid in time. */
async function paid(shop: DemoShop) {
  const sale = await saleAtCounter(shop);
  await deliver(settleCharge(SECRET, sale.reference, "succeeded"));
  return sale;
}

const issuesOf = async (shop: DemoShop, query = "") =>
  (
    (
      await ownerOf(shop)
        .get(`/businesses/${shop.businessId}/payment-issues${query}`)
        .expect(200)
    ).body as { issues: PaymentIssueView[] }
  ).issues;
const choose = (shop: DemoShop, issueId: string, body: object) =>
  ownerOf(shop).post(
    `/businesses/${shop.businessId}/payment-issues/${issueId}/late`,
    body,
  );
const saleOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.sale.findFirstOrThrow({
      include: { tenders: { orderBy: { id: "asc" } } },
      where: { id: saleId },
    }),
  );
const movementsOf = (shop: DemoShop, saleId: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.stockMovement.findMany({ where: { sourceId: saleId } }),
  );
const saleView = async (shop: DemoShop, saleId: string) =>
  (
    await ownerOf(shop)
      .get(`/businesses/${shop.businessId}/sales/${saleId}`)
      .expect(200)
  ).body as SaleView;

describe("a payment that came late (S5)", () => {
  it("is taken as payment for the sale when the business says so, once", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await paidLate(shop);
    expect((await saleOf(shop, sale.saleId)).status).toBe("EXPIRED");
    const [issue, ...others] = await issuesOf(shop);
    expect(others).toEqual([]);
    expect(issue).toMatchObject({
      amount: "9000",
      canComplete: true,
      kind: "LATE_SUCCESS",
      owner: "MERCHANT",
      resolution: null,
      sale: { id: sale.saleId, number: sale.number, total: "9000" },
      status: "OPEN",
    });
    // Enough of the number to recognise, never all of it.
    expect(issue?.payer).toMatch(/\d{2}$/);
    expect(issue?.payer).not.toMatch(/^\+?\d{10,}$/);
    const before = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { requestReference: sale.reference },
      }),
    );

    const done = await choose(shop, issue?.id ?? "", { choice: "COMPLETE" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      canComplete: false,
      resolution: "SALE_COMPLETED",
      status: "RESOLVED",
    });
    const completed = await saleOf(shop, sale.saleId);
    expect(completed.status).toBe("COMPLETED");
    // The tender that was abandoned stays so; the payment stands as its own.
    expect(completed.tenders).toMatchObject([
      { amount: 9000n, method: "QR", status: "ABANDONED" },
      {
        amount: 9000n,
        evidenceClass: "PROVIDER_VERIFIED",
        method: "QR",
        reference: sale.reference,
        status: "CONFIRMED",
      },
    ]);
    // The goods leave stock now: their hold went when the sale ran out.
    expect(
      (await movementsOf(shop, sale.saleId)).map((one) => one.quantity),
    ).toEqual([-2000n]);
    const receipt = await withTenant(shop.businessId, (tx) =>
      tx.receipt.count({ where: { saleId: sale.saleId } }),
    );
    expect(receipt).toBe(1);
    // The payment's own record is as it was.
    const after = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { requestReference: sale.reference },
      }),
    );
    expect(after).toEqual(before);
    // Paid, and not yet paid out.
    const view = await saleView(shop, sale.saleId);
    expect(view.tenders.map((tender) => tender.payout)).toEqual([
      null,
      { at: null, state: "PENDING" },
    ]);

    expect(
      (await choose(shop, issue?.id ?? "", { choice: "COMPLETE" })).status,
    ).toBe(409);
    expect(await issuesOf(shop)).toEqual([]);
    expect(await issuesOf(shop, "?status=RESOLVED")).toMatchObject([
      { id: issue?.id, resolution: "SALE_COMPLETED" },
    ]);
    const audit = await opsDb.auditEvent.findMany({
      select: { action: true },
      where: {
        action: { in: ["payment.exception_resolved", "sale.completed_late"] },
        businessId: shop.businessId,
      },
    });
    expect(audit.map((one) => one.action).sort()).toEqual([
      "payment.exception_resolved",
      "sale.completed_late",
    ]);
  });

  it("is recorded as given back when the business says so, and the sale stays as it ended", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await paidLate(shop);
    const [issue] = await issuesOf(shop);
    await choose(shop, issue?.id ?? "", { choice: "REFUND" }).expect(400);
    await choose(shop, issue?.id ?? "", {
      choice: "REFUND",
      method: "PROVIDER",
    }).expect(400);
    const done = await choose(shop, issue?.id ?? "", {
      choice: "REFUND",
      method: "CASH",
      note: "Gave Kwame his GHS 90 back at the counter",
    });
    expect(done.body).toMatchObject({
      resolution: "REFUND_RECORDED",
      status: "RESOLVED",
    });
    expect((await saleOf(shop, sale.saleId)).status).toBe("EXPIRED");
    expect(await movementsOf(shop, sale.saleId)).toEqual([]);
    const refunds = await withTenant(shop.businessId, (tx) =>
      tx.paymentRefund.findMany(),
    );
    expect(refunds).toMatchObject([
      {
        amount: 9000n,
        // The shop's word, not the provider's (INV-9).
        evidenceClass: "MERCHANT_REPORTED",
        exceptionId: issue?.id,
        method: "CASH",
        recordedBy: shop.membershipId,
      },
    ]);
    // Decided once: it cannot now be taken as payment as well.
    expect(
      (await choose(shop, issue?.id ?? "", { choice: "COMPLETE" })).status,
    ).toBe(409);
    // The money is back with the customer: the sale reads as not paid,
    // no longer as a payment still on its way.
    const state = await ownerOf(shop).get(`/sales/${sale.saleId}/payment`);
    expect([state.status, (state.body as { state: string }).state]).toEqual([
      200,
      "EXPIRED",
    ]);
  });

  it("can only be given back when part of the sale was paid at the counter", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await paidLate(shop, 4000n);
    const [issue] = await issuesOf(shop);
    expect(issue).toMatchObject({ amount: "5000", canComplete: false });
    expect(
      (await choose(shop, issue?.id ?? "", { choice: "COMPLETE" })).status,
    ).toBe(409);
    expect((await saleOf(shop, sale.saleId)).status).toBe("EXPIRED");
    expect(await movementsOf(shop, sale.saleId)).toEqual([]);
    await choose(shop, issue?.id ?? "", {
      choice: "REFUND",
      method: "MOMO",
    }).expect(200);
  });

  it("is a manager's to decide, in their own business", async () => {
    const shop = await createDemoShop(opsDb);
    await paidLate(shop);
    const [issue] = await issuesOf(shop);
    const path = `/businesses/${shop.businessId}/payment-issues`;
    const cashier = await signedUp(app);
    await opsDb.membership.create({
      data: {
        businessId: shop.businessId,
        id: newId(),
        name: "Esi",
        personId: cashier.personId,
        role: "CASHIER",
      },
    });
    expect((await cashier.as.get(path)).status).toBe(403);
    expect(
      (
        await cashier.as.post(`${path}/${issue?.id ?? ""}/late`, {
          choice: "COMPLETE",
        })
      ).status,
    ).toBe(403);
    const stranger = ownerOf(await createDemoShop(opsDb));
    expect((await stranger.get(path)).status).toBe(404);
    expect(
      (
        await stranger.post(`${path}/${issue?.id ?? ""}/late`, {
          choice: "COMPLETE",
        })
      ).status,
    ).toBe(404);
    expect((await ownerOf(shop).get(`${path}/${newId()}`)).status).toBe(404);
    expect(
      (await ownerOf(shop).get(`${path}/${issue?.id ?? ""}`)).body,
    ).toMatchObject({
      id: issue?.id,
      kind: "LATE_SUCCESS",
    });
    // Still open: nobody who tried was allowed to decide it.
    expect(await issuesOf(shop)).toHaveLength(1);
  });

  it("is the only kind the business decides", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await saleAtCounter(shop);
    // The provider took GHS 80.00 of the GHS 90.00.
    await deliver(settleCharge(SECRET, sale.reference, "succeeded", 8000n));
    const [issue] = await issuesOf(shop);
    expect(issue).toMatchObject({
      canComplete: false,
      kind: "AMOUNT_MISMATCH",
      owner: "OPERATOR",
    });
    expect(
      (await choose(shop, issue?.id ?? "", { choice: "COMPLETE" })).status,
    ).toBe(409);
    expect(await issuesOf(shop)).toHaveLength(1);
  });
});

describe("payouts", () => {
  type Listed = { payouts: PayoutRow[] } & PayoutsPending;
  const payoutsOf = async (shop: DemoShop) =>
    (
      await ownerOf(shop)
        .get(`/businesses/${shop.businessId}/payouts`)
        .expect(200)
    ).body as Listed;

  it("shows what is paid, what has reached the wallet, and what is being checked, as three things", async () => {
    const shop = await createDemoShop(opsDb);
    const [first, second, third] = [
      await paid(shop),
      await paid(shop),
      await paid(shop),
    ];
    const attempts = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findMany({ orderBy: { confirmedAt: "asc" } }),
    );
    const net = attempts[0]?.netAmount ?? 0n;
    const fee = 9000n - net;
    expect(fee).toBeGreaterThan(0n);

    // Paid, and nothing paid out yet.
    expect(await payoutsOf(shop)).toEqual({
      checking: { amount: "0", payments: 0 },
      next: null,
      own: null,
      payouts: [],
      pending: { amount: (net * 3n).toString(), payments: 3 },
    });
    expect((await saleView(shop, first.saleId)).tenders[0]?.payout).toEqual({
      at: null,
      state: "PENDING",
    });

    // The provider pays out for the first two.
    const account = await opsDb.settlementAccount.findFirstOrThrow({
      where: { businessId: shop.businessId },
    });
    const payout = recordSettlement({
      amountMinor: net * 2n,
      payeeCode: account.providerPayeeCode ?? "",
      references: [first.reference, second.reference],
    });
    await reconcile({ only: shop, trigger: "SCHEDULED" });
    const listed = await payoutsOf(shop);
    expect(listed.pending).toEqual({ amount: net.toString(), payments: 1 });
    expect(listed.payouts).toMatchObject([
      {
        amount: (net * 2n).toString(),
        expected: (net * 2n).toString(),
        fees: (fee * 2n).toString(),
        gross: "18000",
        paidAt: payout.at.toISOString(),
        payments: 2,
      },
    ]);
    expect((await saleView(shop, first.saleId)).tenders[0]?.payout).toEqual({
      at: payout.at.toISOString(),
      state: "PAID_OUT",
    });
    const opened = await ownerOf(shop)
      .get(
        `/businesses/${shop.businessId}/payouts/${listed.payouts[0]?.id ?? ""}`,
      )
      .expect(200);
    const view = opened.body as PayoutView;
    expect(view.covered.map((one) => one.sale?.number).sort()).toEqual(
      [first.number, second.number].sort(),
    );
    expect(view.covered[0]).toMatchObject({
      fees: fee.toString(),
      gross: "9000",
      net: net.toString(),
    });
    expect(view.wallet).not.toBe(account.msisdn);
    expect(view.wallet.slice(-2)).toBe(account.msisdn.slice(-2));

    // The third's payout does not come: it is being checked, and still paid.
    await reconcile({ now: later(3 * DAY), only: shop, trigger: "SCHEDULED" });
    expect(await payoutsOf(shop)).toMatchObject({
      checking: { amount: net.toString(), payments: 1 },
      pending: { amount: "0", payments: 0 },
    });
    expect((await saleView(shop, third.saleId)).tenders[0]).toMatchObject({
      payout: { at: null, state: "CHECKING" },
      status: "CONFIRMED",
      verified: true,
    });
    expect(await issuesOf(shop)).toMatchObject([
      { kind: "SETTLEMENT_MISMATCH", owner: "OPERATOR" },
    ]);
  });

  it("are for those who work across the whole business", async () => {
    const shop = await createDemoShop(opsDb);
    const path = `/businesses/${shop.businessId}/payouts`;
    const manager = await signedUp(app);
    await opsDb.membership.create({
      data: {
        allBranches: false,
        businessId: shop.businessId,
        id: newId(),
        name: "Yaw",
        personId: manager.personId,
        role: "MANAGER",
      },
    });
    expect((await manager.as.get(path)).status).toBe(403);
    const cashier = await signedUp(app);
    await opsDb.membership.create({
      data: {
        businessId: shop.businessId,
        id: newId(),
        name: "Esi",
        personId: cashier.personId,
        role: "CASHIER",
      },
    });
    expect((await cashier.as.get(path)).status).toBe(403);
    expect((await ownerOf(await createDemoShop(opsDb)).get(path)).status).toBe(
      404,
    );
    expect((await ownerOf(shop).get(`${path}/${newId()}`)).status).toBe(404);
  });
});

describe("what a person at Omari does with an exception", () => {
  const operator = { id: newId() };
  const issueOf = (shop: DemoShop) =>
    withTenant(shop.businessId, (tx) =>
      tx.paymentException.findFirstOrThrow({ orderBy: { id: "desc" } }),
    );

  it("sends a payment back through the provider once, for what the provider took", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await saleAtCounter(shop);
    // The provider took GHS 80.00 of the GHS 90.00: the sale never completed.
    await deliver(settleCharge(SECRET, sale.reference, "succeeded", 8000n));
    const held = heldCharge(sale.reference);
    if (held) held.amountMinor = 8000n;
    const issue = await issueOf(shop);
    expect(issue.kind).toBe("AMOUNT_MISMATCH");
    const reason = "Customer charged GHS 80 for a sale that did not complete.";

    await refundThroughProvider(shop.businessId, issue.id, operator, reason);
    expect(refundSent(`rfd_${issue.id}`)).toBe(true);
    const refunds = await withTenant(shop.businessId, (tx) =>
      tx.paymentRefund.findMany(),
    );
    expect(refunds).toMatchObject([
      {
        amount: 8000n,
        evidenceClass: "PROVIDER_VERIFIED",
        exceptionId: issue.id,
        method: "PROVIDER",
        note: reason,
        providerReference: `mem_rfd_${issue.id}`,
        recordedBy: operator.id,
      },
    ]);
    expect(await issueOf(shop)).toMatchObject({
      resolution: "PROVIDER_REFUND",
      resolvedBy: operator.id,
      status: "RESOLVED",
    });
    // The payment itself is as it was: the refund is a fact of its own.
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { requestReference: sale.reference },
      }),
    );
    expect(attempt.status).toBe("SUCCEEDED");
    await expect(
      refundThroughProvider(shop.businessId, issue.id, operator, reason),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await withTenant(shop.businessId, (tx) => tx.paymentRefund.count()),
    ).toBe(1);
  });

  it("refuses a refund the provider will not send, and leaves the exception open", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await paidLate(shop);
    const issue = await issueOf(shop);
    // The provider no longer holds the money as taken.
    const held = heldCharge(sale.reference);
    if (held) held.state = "failed";
    await expect(
      refundThroughProvider(
        shop.businessId,
        issue.id,
        operator,
        "Refund asked for.",
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await issueOf(shop)).status).toBe("OPEN");
    expect(
      await withTenant(shop.businessId, (tx) => tx.paymentRefund.count()),
    ).toBe(0);
  });

  it("marks a payout settled with the provider as paid out", async () => {
    const shop = await createDemoShop(opsDb);
    const sale = await paid(shop);
    await reconcile({ now: later(3 * DAY), only: shop, trigger: "SCHEDULED" });
    const issue = await issueOf(shop);
    expect(issue.kind).toBe("SETTLEMENT_MISMATCH");
    await withTenant(shop.businessId, (tx) =>
      closeException(
        tx,
        issue,
        { id: operator.id, type: "OPERATOR" },
        "SETTLED_WITH_PROVIDER",
        "The provider's statement shows it paid on the 12th.",
      ),
    );
    const attempt = await withTenant(shop.businessId, (tx) =>
      tx.paymentAttempt.findFirstOrThrow({
        where: { requestReference: sale.reference },
      }),
    );
    expect(attempt.settlementStatus).toBe("SETTLED");
    expect(attempt.settledAt).not.toBeNull();
    expect((await saleView(shop, sale.saleId)).tenders[0]?.payout?.state).toBe(
      "PAID_OUT",
    );
    await expect(
      withTenant(shop.businessId, (tx) =>
        closeException(
          tx,
          issue,
          { id: operator.id, type: "OPERATOR" },
          "NO_ACTION_NEEDED",
          null,
        ),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
