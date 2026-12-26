import { describe, expect, it } from "vitest";

import {
  ACCESS_GROUPS,
  accessOf,
  holdsItem,
  type StaffRole,
  tidyAccess,
  usualAccess,
  withItem,
} from "./access";
import { type Permission, PERMISSIONS } from "./staff";

const ROLES: StaffRole[] = ["CASHIER", "MANAGER", "STOCK_KEEPER"];
const items = ACCESS_GROUPS.flatMap((group) => group.items);
const itemWith = (permission: Permission) => {
  const found = items.find((item) => item.permissions.includes(permission));
  if (!found) throw new Error(permission);
  return found;
};

describe("what an owner may give", () => {
  it("is every permission once, but the owner's own and the ones all have", () => {
    const given = items.flatMap((item) => item.permissions);
    expect(new Set(given).size).toBe(given.length);
    expect(
      Object.keys(PERMISSIONS)
        .filter((one) => !given.includes(one as Permission))
        .sort(),
    ).toEqual([
      "access.manage",
      "business.close",
      "business.onboard",
      "business.view",
      "device.manage",
      "device.register",
      "ownership.transfer",
      "settlement.manage",
      "subscription.manage",
    ]);
  });

  it("holds each role's usual access whole, so changing nothing changes nothing", () => {
    for (const role of ROLES)
      expect(tidyAccess(role, usualAccess(role))).toEqual(usualAccess(role));
  });
});

describe("accessOf", () => {
  it("takes a person's own access before their role's, and that before the usual", () => {
    const byRole = { CASHIER: ["sale.create"] };
    expect(accessOf("CASHIER", null, null)).toEqual(usualAccess("CASHIER"));
    expect(accessOf("STOCK_KEEPER", byRole, null)).toEqual(
      usualAccess("STOCK_KEEPER"),
    );
    expect(accessOf("CASHIER", byRole, null)).toEqual([
      "business.view",
      "device.register",
      "sale.create",
    ]);
    expect(accessOf("CASHIER", byRole, [])).toEqual([
      "business.view",
      "device.register",
    ]);
  });

  it("never takes from an owner, and never gives what is the owner's alone", () => {
    expect(accessOf("OWNER", { OWNER: [] }, [])).toEqual(usualAccess("OWNER"));
    const all = accessOf("CASHIER", null, Object.keys(PERMISSIONS));
    for (const one of [
      "access.manage",
      "settlement.manage",
      "ownership.transfer",
      "staff.manage",
    ])
      expect(all).not.toContain(one);
    expect(accessOf("CASHIER", null, ["made.up", 7])).toEqual([
      "business.view",
      "device.register",
    ]);
  });
});

describe("withItem", () => {
  it("gives what an item needs, and takes what needs it", () => {
    const profit = withItem("CASHIER", [], itemWith("profit.view"), true);
    expect(profit).toContain("report.view_financial");
    expect(profit).toContain("report.view_operational");

    const none = withItem(
      "CASHIER",
      usualAccess("CASHIER"),
      itemWith("sale.create"),
      false,
    );
    for (const one of [
      "sale.create",
      "sale.view_own",
      "sale.discount_within_limit",
      "sale.return_within_limit",
      "credit.give",
    ])
      expect(none).not.toContain(one);
    expect(none).toContain("credit.collect");
  });

  it("leaves every item off once taken, and on once given", () => {
    for (const role of ROLES)
      for (const item of items) {
        if (item.only && item.only !== role) continue;
        const on = withItem(role, usualAccess(role), item, true);
        expect(holdsItem({ permissions: on }, item)).toBe(true);
        const off = withItem(role, on, item, false);
        expect(off.some((one) => item.permissions.includes(one))).toBe(false);
      }
  });
});
