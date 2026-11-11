import type { PlanRow, SmsCreditsView } from "@omari/core";

import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { signedUp } from "../../../test/person";
import { onPlan, shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { grantAllowances } from "./allowance";

/*
 * Plans (design 7.25, build plan 8.1): data set in the console, limits on
 * branches, staff and phones held under competing requests, a monthly SMS
 * allowance given once, and Omari's fee read from the plan.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const code = (response: { body: unknown }) =>
  (response.body as { code?: string }).code;

const addBranch = (shop: TestShop, name: string) =>
  shop.owner.as.post(`${shop.path}/branches`, { location: "Kaneshie", name });

const invite = (shop: TestShop, phone: string) =>
  shop.owner.as.post(`${shop.path}/invitations`, {
    allBranches: true,
    branchIds: [],
    name: "Kojo",
    phone,
    role: "CASHIER",
  });

describe("a plan's limits", () => {
  it("open branches: a closed one gives its place back", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { maxBranches: 2 });

    const second = (await addBranch(shop, "Kejetia").expect(201)).body as {
      id: string;
    };
    expect(code(await addBranch(shop, "Adum").expect(403))).toBe(
      "PLAN_LIMIT_BRANCHES",
    );

    await shop.owner.as
      .post(`${shop.path}/branches/${second.id}/close`)
      .expect(200);
    await addBranch(shop, "Adum").expect(201);
  });

  it("holds when two branches are added at once with room for one", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { maxBranches: 2 });

    const statuses = (
      await Promise.all(
        ["Kejetia", "Adum", "Osu"].map((name) => addBranch(shop, name)),
      )
    ).map((response) => response.status);

    expect(statuses.sort()).toEqual([201, 403, 403]);
  });

  it("staff besides the owner, with open invitations counted, and checked again on joining", async () => {
    const shop = await shopWithOwner(app);
    const planId = await onPlan(shop.businessId, { maxStaff: 1 });
    const kojo = await signedUp(app);

    const offer = (await invite(shop, kojo.phone).expect(201)).body as {
      id: string;
    };
    // The invitation holds the one place.
    const ama = await signedUp(app);
    expect(code(await invite(shop, ama.phone).expect(403))).toBe(
      "PLAN_LIMIT_STAFF",
    );

    // Room for two now: Ama is invited too. Then the plan shrinks again,
    // and Kojo, invited first, takes the one place left.
    await opsDb.plan.update({ data: { maxStaff: 2 }, where: { id: planId } });
    const second = (await invite(shop, ama.phone).expect(201)).body as {
      id: string;
    };
    await opsDb.plan.update({ data: { maxStaff: 1 }, where: { id: planId } });
    const accept = (who: typeof kojo, id: string) =>
      who.as.post(`/me/invitations/${shop.businessId}/${id}/accept`);
    await accept(kojo, offer.id).expect(204);
    expect(code(await accept(ama, second.id).expect(403))).toBe(
      "PLAN_LIMIT_STAFF",
    );
  });

  it("phones approved to work, the owner's own too", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { maxDevices: 1 });
    const cashier = await shop.join("CASHIER");

    await shop.owner.as
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Owner" })
      .expect(201);
    const waiting = (
      await cashier.as
        .post(`${shop.path}/devices`, {
          branchId: shop.branchId,
          name: "Counter",
        })
        .expect(201)
    ).body as { id: string; status: string };
    // A phone may wait; it cannot start working.
    expect(waiting.status).toBe("PENDING");
    expect(
      code(
        await shop.owner.as
          .post(`${shop.path}/devices/${waiting.id}/approve`)
          .expect(403),
      ),
    ).toBe("PLAN_LIMIT_PHONES");
  });

  it("is no limit where the plan leaves it empty", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { maxBranches: null });
    for (const name of ["Kejetia", "Adum", "Osu"])
      await addBranch(shop, name).expect(201);
  });
});

describe("the monthly SMS allowance", () => {
  it("is given once a month to an approved business, and not to one that is not", async () => {
    const shop = await shopWithOwner(app);
    const plan = (
      await opsDb.plan.findUniqueOrThrow({
        where: { id: await onPlan(shop.businessId, { smsAllowance: 50 }) },
      })
    ).name;
    const draft = await shopWithOwner(app, { status: "DRAFT" });
    await onPlan(draft.businessId, { smsAllowance: 50 });

    expect(await grantAllowances({ businessId: shop.businessId })).toBe(1);
    expect(await grantAllowances({ businessId: shop.businessId })).toBe(0);
    expect(await grantAllowances({ businessId: draft.businessId })).toBe(0);

    const credits = (
      await shop.owner.as.get(`${shop.path}/sms-credits`).expect(200)
    ).body as SmsCreditsView;
    expect(credits.available).toBe("50");
    expect(credits.entries[0]?.note).toBe(
      `This month's allowance on the ${plan} plan`,
    );
  });
});

describe("plans in the console", () => {
  it("are added and changed by those who manage plans, and a business is moved with a reason", async () => {
    const operator = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    const name = `Shop ${newId().slice(-6)}`;
    const plan = {
      active: true,
      feeBasisPoints: 100,
      isDefault: false,
      maxBranches: 3,
      maxDevices: 5,
      maxStaff: 10,
      name,
      position: 900,
      price: "15000",
      smsAllowance: 200,
    };

    const added = (await operator.as.post("/plans", plan).expect(201)).body as {
      id: string;
    };
    await operator.as
      .put(`/plans/${added.id}`, { ...plan, price: "17500" })
      .expect(200);
    await operator.as
      .put(`/businesses/${shop.businessId}/plan`, {
        planId: added.id,
        reason: "Asked for three branches",
      })
      .expect(204);

    // The list leads with the plan new businesses start on. The test
    // database keeps every test's plans, so this one is read by its id.
    const { plans } = (await operator.as.get("/plans").expect(200)).body as {
      plans: PlanRow[];
    };
    expect(plans[0]?.isDefault).toBe(true);
    expect(
      await opsDb.plan.findUniqueOrThrow({ where: { id: added.id } }),
    ).toMatchObject({ maxBranches: 3, name, price: 17_500n });
    expect(
      (
        (await operator.as.get(`/businesses/${shop.businessId}`).expect(200))
          .body as { plan: { id: string; name: string } }
      ).plan,
    ).toEqual({ id: added.id, name });
    // The business sees in its audit trail that Omari moved it.
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "plan.business_moved", resourceId: shop.businessId },
    });
    expect(audit?.reason).toBe("Asked for three branches");

    // A plan no longer offered takes nobody new.
    await operator.as
      .put(`/plans/${added.id}`, { ...plan, active: false })
      .expect(200);
    const other = await shopWithOwner(app);
    expect(
      code(
        await operator.as
          .put(`/businesses/${other.businessId}/plan`, {
            planId: added.id,
            reason: "Wrong plan",
          })
          .expect(409),
      ),
    ).toBe("CONFLICT");
  });

  it("are closed to an operator who does not manage plans", async () => {
    const operator = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    await operator.as.get("/plans").expect(403);
  });

  it("keep one default plan, and it must be offered", async () => {
    // In a transaction never committed: the default is every test's.
    await expect(
      opsDb.$transaction(async (tx) => {
        await tx.plan.create({
          data: { id: newId(), isDefault: true, name: "Second", price: 0n },
        });
      }),
    ).rejects.toThrow(/plan_one_default/);
    await expect(
      opsDb.plan.create({
        data: {
          active: false,
          id: newId(),
          isDefault: false,
          name: "Fine",
          price: 0n,
          smsAllowance: -1,
        },
      }),
    ).rejects.toThrow(/plan_amounts/);
  });
});
