import {
  type ExceptionCaseView,
  type ExceptionQueueRow,
  newId,
} from "@omari/core";
import { randomInt } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { openCustomerSale, startAttempt } from "../payments";

/*
 * Payment exceptions in the console (UI-SPEC items 159, 160, build plan
 * 4.9): the queue by kind, age and owner, a case with its evidence, and
 * closing one with a reason. What a refund through the provider does is
 * tested with payments; here, who may ask for one.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

/** A payment waiting on the customer, and an exception of `kind` raised on it. */
async function raised(
  shop: DemoShop,
  kind: "LATE_SUCCESS" | "ORPHAN_PROVIDER_TXN" | "UNRESOLVED_PENDING",
) {
  const { payToken, saleId } = await openCustomerSale(
    shop.businessId,
    shop.branchId,
    2500n,
  );
  const msisdn = `+23324${String(randomInt(100_000)).padStart(5, "0")}67`;
  await startAttempt(payToken, { msisdn, network: "MTN" });
  const attempt = await withTenant(shop.businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({ where: { tender: { saleId } } }),
  );
  const id = newId();
  const orphan = kind === "ORPHAN_PROVIDER_TXN";
  await withTenant(shop.businessId, (tx) =>
    tx.paymentException.create({
      data: {
        attemptId: orphan ? null : attempt.id,
        businessId: shop.businessId,
        detail: orphan
          ? { amount: "4200", reference: `omr_stray_${id}` }
          : { amount: "2500", status: "PENDING" },
        id,
        kind,
        saleId: orphan ? null : saleId,
      },
    }),
  );
  return { attempt, id, msisdn, saleId };
}

const stateOf = (shop: DemoShop, id: string) =>
  withTenant(shop.businessId, (tx) =>
    tx.paymentException.findFirstOrThrow({ where: { id } }),
  );

describe("the exception queue", () => {
  it("lists open exceptions oldest first, by kind and by whose it is to act", async () => {
    const shop = await createDemoShop(opsDb);
    await raised(shop, "LATE_SUCCESS");
    await raised(shop, "ORPHAN_PROVIDER_TXN");
    const operator = await signedInOperator(app);
    const queue = async (query = "") =>
      (
        (await operator.as.get(`/exceptions${query}`).expect(200)).body as {
          queue: ExceptionQueueRow[];
        }
      ).queue;

    // Every business's, a page at a time: the test database holds many.
    const open = await queue();
    expect(open.length).toBeGreaterThan(0);
    expect(open.length).toBeLessThanOrEqual(50);
    expect(open.every((row) => row.status === "OPEN")).toBe(true);
    expect([...open].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(open);

    const theirs = await queue("?owner=MERCHANT");
    expect(theirs.length).toBeGreaterThan(0);
    expect(new Set(theirs.map((row) => row.kind))).toEqual(
      new Set(["LATE_SUCCESS"]),
    );
    expect(new Set(theirs.map((row) => row.owner))).toEqual(
      new Set(["MERCHANT"]),
    );
    const ours = await queue("?owner=OPERATOR");
    expect(ours.some((row) => row.kind === "LATE_SUCCESS")).toBe(false);
    const strays = await queue("?kind=ORPHAN_PROVIDER_TXN");
    expect(new Set(strays.map((row) => row.kind))).toEqual(
      new Set(["ORPHAN_PROVIDER_TXN"]),
    );
    // A kind that is never the business's, asked for as the business's.
    expect(await queue("?kind=ORPHAN_PROVIDER_TXN&owner=MERCHANT")).toEqual([]);
    await operator.as.get("/exceptions?kind=NOT_A_KIND").expect(400);
  });

  it("opens a case with its evidence, and says so in the business's audit trail", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    const made = await raised(shop, "UNRESOLVED_PENDING");
    const operator = await signedInOperator(app);
    const opened = await operator.as
      .get(`/exceptions/${shop.businessId}/${made.id}`)
      .expect(200);
    expect(opened.body as ExceptionCaseView).toMatchObject({
      amount: "2500",
      attempt: {
        amount: "2500",
        network: "MTN",
        payer: made.msisdn,
        reference: made.attempt.requestReference,
        settlementStatus: "UNSETTLED",
        status: "PENDING",
      },
      businessName: "Hafsa Stores",
      detail: { amount: "2500", status: "PENDING" },
      kind: "UNRESOLVED_PENDING",
      owner: "OPERATOR",
      refunds: [],
      sale: { id: made.saleId, status: "AWAITING_PAYMENT", total: "2500" },
      status: "OPEN",
    });
    const audit = await opsDb.auditEvent.findFirst({
      where: {
        action: "payment.exception_read",
        actorId: operator.id,
        businessId: shop.businessId,
        resourceId: made.id,
      },
    });
    expect(audit).not.toBeNull();
    // Another business's id with this exception's opens nothing.
    const other = await createDemoShop(opsDb);
    await operator.as
      .get(`/exceptions/${other.businessId}/${made.id}`)
      .expect(404);
  });
});

describe("closing an exception", () => {
  it("takes a reason, closes it once in the operator's name, and leaves a late payment to the business", async () => {
    const shop = await createDemoShop(opsDb);
    const stray = await raised(shop, "ORPHAN_PROVIDER_TXN");
    const late = await raised(shop, "LATE_SUCCESS");
    const operator = await signedInOperator(app);
    const path = `/exceptions/${shop.businessId}/${stray.id}/resolve`;
    const reason = "The provider confirmed it was their own test charge.";

    await operator.as
      .post(path, { resolution: "NO_ACTION_NEEDED" })
      .expect(400);
    await operator.as
      .post(path, { reason: "ok", resolution: "NO_ACTION_NEEDED" })
      .expect(400);
    // What only the business or the provider can do is not an operator's word.
    await operator.as
      .post(path, { reason, resolution: "SALE_COMPLETED" })
      .expect(400);
    expect((await stateOf(shop, stray.id)).status).toBe("OPEN");

    await operator.as
      .post(path, { reason, resolution: "NO_ACTION_NEEDED" })
      .expect(204);
    expect(await stateOf(shop, stray.id)).toMatchObject({
      note: reason,
      resolution: "NO_ACTION_NEEDED",
      resolvedBy: operator.id,
      status: "RESOLVED",
    });
    expect(
      (await operator.as.post(path, { reason, resolution: "NO_ACTION_NEEDED" }))
        .status,
    ).toBe(409);
    const audit = await opsDb.auditEvent.findFirst({
      where: {
        action: "payment.exception_resolved",
        actorId: operator.id,
        businessId: shop.businessId,
        resourceId: stray.id,
      },
    });
    expect(audit?.reason).toBe(reason);
    // Newest first once closed.
    const closed = (
      (await operator.as.get("/exceptions?status=RESOLVED").expect(200))
        .body as {
        queue: ExceptionQueueRow[];
      }
    ).queue;
    expect([...closed].sort((a, b) => (a.id < b.id ? 1 : -1))).toEqual(closed);

    const theirs = await operator.as.post(
      `/exceptions/${shop.businessId}/${late.id}/resolve`,
      { reason, resolution: "NO_ACTION_NEEDED" },
    );
    expect(theirs.status).toBe(409);
    expect((await stateOf(shop, late.id)).status).toBe("OPEN");
  });

  it("is closed to operators without the permission, and a refund needs its own", async () => {
    const shop = await createDemoShop(opsDb);
    const made = await raised(shop, "UNRESOLVED_PENDING");
    const at = `/exceptions/${shop.businessId}/${made.id}`;
    const reason = "Customer was charged for a sale that did not complete.";

    const outsider = await signedInOperator(
      app,
      await roleWith(["payment.reconcile", "wallet.review"]),
    );
    expect((await outsider.as.get("/exceptions")).status).toBe(403);
    expect((await outsider.as.get(at)).status).toBe(403);
    expect(
      (
        await outsider.as.post(`${at}/resolve`, {
          reason,
          resolution: "NO_ACTION_NEEDED",
        })
      ).status,
    ).toBe(403);

    // Reading and closing is not sending money back.
    const resolver = await signedInOperator(
      app,
      await roleWith(["payment.resolve"]),
    );
    await resolver.as.get(at).expect(200);
    expect((await resolver.as.post(`${at}/refund`, { reason })).status).toBe(
      403,
    );

    // With the permission, only a confirmed payment can go back.
    const finance = await signedInOperator(
      app,
      await roleWith(["payment.resolve", "refund.initiate"]),
    );
    await finance.as.post(`${at}/refund`, { reason: "no" }).expect(400);
    expect((await finance.as.post(`${at}/refund`, { reason })).status).toBe(
      409,
    );
    expect((await stateOf(shop, made.id)).status).toBe("OPEN");
    const refunds = await withTenant(shop.businessId, (tx) =>
      tx.paymentRefund.count(),
    );
    expect(refunds).toBe(0);
  });
});
