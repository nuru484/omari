import {
  newId,
  type ReconciliationItemView,
  type ReconciliationRunView,
} from "@omari/core";

import { afterAll, describe, expect, it, vi } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { openCustomerSale, startAttempt } from "../payments";

// A run from the console reads every business. The test database holds
// every payment every test ever made, so here a run is kept to one shop.
const scope = vi.hoisted(() => ({ businessId: "" }));
vi.mock("../payments", async (original) => {
  const actual = await original<typeof import("../payments")>();
  return {
    ...actual,
    reconcile: (options: Parameters<typeof actual.reconcile>[0]) =>
      actual.reconcile({ ...options, only: { businessId: scope.businessId } }),
  };
});

/*
 * Reconciliation in the console (UI-SPEC item 157, build plan 4.8): who
 * may see the runs, what a run shows, and Run now.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const DAY = 24 * 3_600_000;

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

describe("reconciliation runs in the console", () => {
  it("runs now in the operator's name, and shows what the run found", async () => {
    const shop = await createDemoShop(opsDb, { name: "Hafsa Stores" });
    scope.businessId = shop.businessId;
    // A payment nobody has answered since the day before yesterday.
    const { payToken, saleId } = await openCustomerSale(
      shop.businessId,
      shop.branchId,
      2500n,
    );
    await startAttempt(payToken, { msisdn: "+233241112207", network: "MTN" });
    // As the schema owner, inside the business: row-level security binds it too.
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${shop.businessId}, true)`;
      await tx.$executeRaw`
        UPDATE payment_attempt SET initiated_at = ${new Date(Date.now() - 2 * DAY)}
        WHERE business_id = ${shop.businessId}::uuid`;
    });

    const operator = await signedInOperator(app);
    // Other test files run reconciliations of their own into this
    // database, and only one may be under way: wait for a gap.
    let started = await operator.as.post("/reconciliation");
    for (let tries = 0; started.status === 409 && tries < 50; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      started = await operator.as.post("/reconciliation");
    }
    expect(started.status).toBe(201);
    const run = started.body as ReconciliationRunView;
    expect(run).toMatchObject({
      counts: { exceptions: 1 },
      error: null,
      provider: "memory",
      startedBy: operator.id,
      status: "COMPLETED",
      trigger: "ON_DEMAND",
    });
    expect(Date.parse(run.windowTo) - Date.parse(run.windowFrom)).toBe(7 * DAY);

    const listed = await operator.as.get("/reconciliation").expect(200);
    const { runs } = listed.body as { runs: ReconciliationRunView[] };
    expect(runs.length).toBeLessThanOrEqual(50);
    expect(runs.map((one) => one.id)).toContain(run.id);
    // Newest first.
    expect([...runs].sort((a, b) => (a.id < b.id ? 1 : -1))).toEqual(runs);

    const opened = await operator.as
      .get(`/reconciliation/${run.id}`)
      .expect(200);
    const { items } = opened.body as { items: ReconciliationItemView[] };
    expect(items).toMatchObject([
      {
        business: "Hafsa Stores",
        detail: { amount: "2500", status: "PENDING" },
        finding: "UNRESOLVED_PENDING",
      },
    ]);
    const raised = await withTenant(shop.businessId, (tx) =>
      tx.paymentException.findMany({ where: { saleId } }),
    );
    expect(raised).toMatchObject([{ kind: "UNRESOLVED_PENDING" }]);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "reconciliation.run_requested", actorId: operator.id },
    });
    expect(audit).not.toBeNull();
  });

  it("is closed to an operator without the permission, and to nobody signed in", async () => {
    const other = await signedInOperator(
      app,
      await roleWith(["wallet.review"]),
    );
    expect((await other.as.get("/reconciliation")).status).toBe(403);
    expect((await other.as.post("/reconciliation")).status).toBe(403);
    const none = await signedInOperator(app, await roleWith([]));
    expect((await none.as.get("/reconciliation")).status).toBe(403);
    const reader = await signedInOperator(
      app,
      await roleWith(["payment.reconcile"]),
    );
    await reader.as.get("/reconciliation").expect(200);
    await reader.as
      .get("/reconciliation/01900000-0000-7000-8000-00000000dead")
      .expect(404);
    await reader.as.get("/reconciliation/not-an-id").expect(400);
  });

  it("refuses a second run while one is under way", async () => {
    const operator = await signedInOperator(app);
    const id = newId();
    await opsDb.reconciliationRun.create({
      data: {
        id,
        provider: "memory",
        trigger: "SCHEDULED",
        windowFrom: new Date(),
        windowTo: new Date(),
      },
    });
    try {
      const refused = await operator.as.post("/reconciliation");
      expect(refused.status).toBe(409);
    } finally {
      // Finished, it no longer stands in the way of the next.
      await opsDb.reconciliationRun.update({
        data: { finishedAt: new Date(), status: "FAILED" },
        where: { id },
      });
    }
  });
});
