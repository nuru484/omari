import {
  type Permission,
  type RoleView,
  type StaffView,
  usualAccess,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner, stepUp, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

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
  (response.body as { code: string }).code;

const mine = async (who: TestMember, businessId: string) => {
  const { body } = await who.as.get("/me/businesses").expect(200);
  const { businesses } = body as {
    businesses: { businessId: string; permissions: Permission[] }[];
  };
  return businesses.find((one) => one.businessId === businessId)?.permissions;
};

describe("what a role allows", () => {
  it("is cut by the owner for everyone who holds it, from their next request, and goes back", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await cashier.as.get(`${shop.path}/customers`).expect(200);
    expect(await mine(cashier, shop.businessId)).toEqual(
      usualAccess("CASHIER"),
    );

    const bare: Permission[] = ["sale.create", "sale.view_own"];
    const cut = await shop.owner.as
      .put(`${shop.path}/roles/CASHIER`, { permissions: bare })
      .expect(200);
    expect(
      (cut.body as { roles: RoleView[] }).roles.find(
        (one) => one.role === "CASHIER",
      ),
    ).toMatchObject({ changed: true, members: 1 });
    await cashier.as.get(`${shop.path}/customers`).expect(403);
    expect(await mine(cashier, shop.businessId)).toEqual(
      expect.not.arrayContaining(["customer.view", "credit.give"]),
    );

    await shop.owner.as
      .put(`${shop.path}/roles/CASHIER`, { permissions: null })
      .expect(200);
    await cashier.as.get(`${shop.path}/customers`).expect(200);
  });

  it("asks for a fresh code before it gives more than the role usually has", async () => {
    const shop = await shopWithOwner(app);
    const more = {
      permissions: [...usualAccess("CASHIER"), "sale.view_all"],
    };
    const refused = await shop.owner.as.put(`${shop.path}/roles/CASHIER`, more);
    expect([refused.status, code(refused)]).toEqual([403, "STEP_UP_REQUIRED"]);
    await stepUp(shop.owner);
    await shop.owner.as.put(`${shop.path}/roles/CASHIER`, more).expect(200);
  });

  it("is the owner's to say: a manager cannot, and never gives what they lack", async () => {
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    const cashier = await shop.join("CASHIER");
    for (const path of [
      `${shop.path}/roles/MANAGER`,
      `${shop.path}/staff/${manager.membershipId}/access`,
      `${shop.path}/staff/${cashier.membershipId}/access`,
    ])
      await manager.as.put(path, { permissions: null }).expect(403);
    await manager.as.get(`${shop.path}/roles`).expect(403);

    // A manager who may not sell does not bring in someone who may.
    await shop.owner.as
      .put(`${shop.path}/staff/${manager.membershipId}/access`, {
        permissions: ["staff.manage"],
      })
      .expect(200);
    await manager.as
      .post(`${shop.path}/invitations`, {
        allBranches: true,
        branchIds: [],
        name: "Kofi Mensah",
        phone: "+233209876501",
        role: "CASHIER",
      })
      .expect(403);
    await shop.owner.as
      .put(`${shop.path}/roles/OWNER`, { permissions: null })
      .expect(400);
  });
});

describe("one person's own access", () => {
  it("stands instead of their role's, never reaches the owner's things, and ends with the role", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    const at = `${shop.path}/staff/${cashier.membershipId}`;
    await stepUp(shop.owner);
    const given = await shop.owner.as
      .put(`${at}/access`, {
        permissions: ["stock.receive", "settlement.manage", "access.manage"],
      })
      .expect(200);
    const view = given.body as StaffView;
    expect(view.ownAccess).toBe(true);
    expect(view.permissions).toEqual([
      "business.view",
      "device.register",
      "stock.receive",
      "stock.view",
    ]);
    await cashier.as.get(`${shop.path}/wallet`).expect(403);
    await cashier.as.get(`${shop.path}/customers`).expect(403);

    // A new role starts from what that role allows.
    const moved = await shop.owner.as
      .put(at, {
        allBranches: true,
        branchIds: [],
        name: "Kofi Mensah",
        role: "STOCK_KEEPER",
      })
      .expect(200);
    expect(moved.body).toMatchObject({
      ownAccess: false,
      permissions: usualAccess("STOCK_KEEPER"),
    });
    const audit = await opsDb.auditEvent.count({
      where: { action: "staff.access_changed", businessId: shop.businessId },
    });
    expect(audit).toBe(1);
  });

  it("is never set for the owner, nor for someone of another business", async () => {
    const [shop, other] = [await shopWithOwner(app), await shopWithOwner(app)];
    await shop.owner.as
      .put(`${shop.path}/staff/${shop.owner.membershipId}/access`, {
        permissions: [],
      })
      .expect(403);
    const theirs = await other.join("CASHIER");
    await shop.owner.as
      .put(`${shop.path}/staff/${theirs.membershipId}/access`, {
        permissions: null,
      })
      .expect(404);
  });
});
