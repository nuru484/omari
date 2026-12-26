import type { PlanRow, SmsCreditsView } from "@omari/core";

import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { signedUp } from "../../../test/person";
import { onPlan, shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, type Tx } from "../../platform/db";
import { mountRoutes } from "../../routes";
import {
  addCredits,
  consumeCredits,
  holdCredits,
  settleAllowance,
} from "../messaging";
import { grantAllowances } from "./allowance";

/*
 * Plans (design 7.25, build plan 8.1): data set in the console, limits on
 * branches, staff and phones held under competing requests, a monthly SMS
 * allowance that starts again each month, and Omari's fee read from the plan.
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
      `This month's texts on the ${plan} plan`,
    );
    expect(credits.month).toMatchObject({ allowance: 50, left: 50 });
  });

  const run = <T>(work: (tx: Tx) => Promise<T>) => opsDb.$transaction(work);
  const books = (shop: TestShop) =>
    opsDb.smsCreditAccount.findUniqueOrThrow({
      select: { allowanceLeft: true, balance: true },
      where: { businessId: shop.businessId },
    });
  const use = (shop: TestShop, credits: bigint) =>
    run((tx) =>
      consumeCredits(tx, { businessId: shop.businessId, credits }, "FREE"),
    );

  it("is used before what was bought, and what is left of it ends with the month", async () => {
    const shop = await shopWithOwner(app);
    const { businessId } = shop;
    await run((tx) => addCredits(tx, "PURCHASE", { businessId, credits: 20n }));
    const month = (name: string, allowance: number) =>
      run((tx) =>
        settleAllowance(tx, { allowance, businessId, month: name, note: "" }),
      );
    await month("2026-11", 50);
    await use(shop, 30n);
    expect(await books(shop)).toEqual({ allowanceLeft: 20n, balance: 40n });

    // December: November's 20 end, the 20 that were bought stay.
    await month("2026-12", 50);
    expect(await books(shop)).toEqual({ allowanceLeft: 50n, balance: 70n });
    expect(await month("2026-12", 50)).toBe(false);

    await use(shop, 60n);
    expect(await books(shop)).toEqual({ allowanceLeft: 0n, balance: 10n });
    await month("2027-01", 0);
    expect(await books(shop)).toEqual({ allowanceLeft: 0n, balance: 10n });
  });

  it("never takes what a message under way has set aside", async () => {
    const shop = await shopWithOwner(app);
    const { businessId } = shop;
    const month = (name: string) =>
      run((tx) =>
        settleAllowance(tx, {
          allowance: 50,
          businessId,
          month: name,
          note: "",
        }),
      );
    await month("2026-11");
    await run((tx) => holdCredits(tx, { businessId, credits: 40n }));
    await month("2026-12");
    expect(await books(shop)).toEqual({ allowanceLeft: 50n, balance: 90n });
  });

  it("follows the plan at once when it is changed in the console", async () => {
    const shop = await shopWithOwner(app);
    const planId = await onPlan(shop.businessId, { smsAllowance: 50 });
    await grantAllowances({ businessId: shop.businessId });
    await use(shop, 30n);
    const operator = await signedInOperator(app);
    const plan = await opsDb.plan.findUniqueOrThrow({ where: { id: planId } });
    const change = (smsAllowance: number) =>
      operator.as
        .put(`/plans/${planId}`, {
          active: plan.active,
          feeBasisPoints: plan.feeBasisPoints,
          isDefault: plan.isDefault,
          maxBranches: plan.maxBranches,
          maxDevices: plan.maxDevices,
          maxStaff: plan.maxStaff,
          name: plan.name,
          position: plan.position,
          price: plan.price.toString(),
          smsAllowance,
        })
        .expect(200);

    await change(80);
    expect(await books(shop)).toEqual({ allowanceLeft: 50n, balance: 50n });
    // Made smaller than what is already used: nothing is left, nothing is owed.
    await change(20);
    expect(await books(shop)).toEqual({ allowanceLeft: 0n, balance: 0n });
  });

  it("can be one business's own, set in the console with a reason", async () => {
    const shop = await shopWithOwner(app);
    await onPlan(shop.businessId, { smsAllowance: 50 });
    const operator = await signedInOperator(app);
    const path = `/businesses/${shop.businessId}/sms-allowance`;
    const month = async () =>
      (
        (await shop.owner.as.get(`${shop.path}/sms-credits`).expect(200))
          .body as SmsCreditsView
      ).month;

    expect((await operator.as.put(path, { allowance: 200 })).status).toBe(400);
    await operator.as
      .put(path, { allowance: 200, reason: "Agreed with the owner" })
      .expect(204);
    expect(await month()).toMatchObject({ allowance: 200, left: 200 });
    // The hourly run agrees, and leaves it alone.
    expect(await grantAllowances({ businessId: shop.businessId })).toBe(0);

    await operator.as
      .put(path, { allowance: null, reason: "Back to the plan" })
      .expect(204);
    expect(await month()).toMatchObject({ allowance: 50, left: 50 });

    const reader = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    expect(
      (await reader.as.put(path, { allowance: 1, reason: "Test" })).status,
    ).toBe(403);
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
