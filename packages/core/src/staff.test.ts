import { describe, expect, it } from "vitest";

import { MEMBER_ROLES, type MemberRole } from "./onboarding";
import { usualAccess } from "./access";
import {
  can,
  canManageRole,
  outranks,
  type Permission,
  PERMISSIONS,
  scopeIsValid,
  zInviteStaff,
  zPin,
} from "./staff";

// Design Appendix A, written out again: O Owner, M Manager, C Cashier,
// S Stock keeper. A change to the table in the code must be made here too.
const APPENDIX_A: [string, string][] = [
  ["sale.create sale.collect_digital", "OMC"],
  ["sale.view_own", "OMC"],
  ["sale.view_all", "OM"],
  ["sale.discount_within_limit", "OMC"],
  ["sale.discount_any sale.approve_override", "OM"],
  ["sale.return_within_limit", "OMC"],
  ["sale.return_any", "OM"],
  ["sale.attach_details", "OMC"],
  ["stock.view", "OMCS"],
  ["stock.receive stock.count", "OMS"],
  ["stock.adjust stocktake.post stock.write_off", "OM"],
  ["transfer.create transfer.receive", "OMS"],
  ["catalogue.manage price.manage recipe.manage", "OM"],
  ["cost.view profit.view profile.edit", "OM"],
  ["customer.view customer.create", "OMC"],
  ["customer.export customer.import customer.erase", "O"],
  ["credit.give", "OMC"],
  ["credit.collect", "OMC"],
  ["credit.write_off credit.terms", "OM"],
  ["campaign.manage", "OM"],
  ["sms_credits.buy", "OM"],
  ["expense.record", "OM"],
  ["invoice.manage", "OM"],
  ["report.view_operational", "OMCS"],
  ["report.view_financial", "OM"],
  ["staff.manage", "OM"],
  ["device.manage", "O"],
  ["branch.manage settings.business", "O"],
  ["settlement.manage subscription.manage business.close", "O"],
  // Not in the appendix's extract: what onboarding, branches and phones need.
  ["business.onboard ownership.transfer access.manage", "O"],
  // The business's own audit trail, operator reads included (design 3.6).
  ["audit.view", "O"],
  ["business.view device.register", "OMCS"],
];
const LETTER: Record<MemberRole, string> = {
  CASHIER: "C",
  MANAGER: "M",
  OWNER: "O",
  STOCK_KEEPER: "S",
};
const EXPECTED = APPENDIX_A.flatMap(([names, roles]) =>
  names.split(" ").map((name) => [name as Permission, roles] as const),
);

describe("the permission catalogue", () => {
  it.each(EXPECTED)("%s is held by %s and nobody else", (permission, roles) => {
    for (const role of MEMBER_ROLES)
      expect(can({ permissions: usualAccess(role) }, permission)).toBe(
        roles.includes(LETTER[role]),
      );
  });

  it("holds exactly the permissions written out above", () => {
    expect(Object.keys(PERMISSIONS).sort()).toEqual(
      EXPECTED.map(([name]) => name).sort(),
    );
  });
});

describe("canManageRole", () => {
  it.each([
    ["OWNER", "MANAGER", true],
    ["OWNER", "CASHIER", true],
    ["OWNER", "STOCK_KEEPER", true],
    ["OWNER", "OWNER", false],
    ["MANAGER", "CASHIER", true],
    ["MANAGER", "STOCK_KEEPER", true],
    ["MANAGER", "MANAGER", false],
    ["MANAGER", "OWNER", false],
    ["CASHIER", "CASHIER", false],
    ["CASHIER", "STOCK_KEEPER", false],
    ["STOCK_KEEPER", "CASHIER", false],
  ] as const)("%s managing a %s: %s", (actor, target, allowed) => {
    expect(canManageRole(actor, target)).toBe(allowed);
  });
});

describe("outranks", () => {
  it.each([
    ["OWNER", "MANAGER", true],
    ["OWNER", "CASHIER", true],
    ["MANAGER", "CASHIER", true],
    ["MANAGER", "STOCK_KEEPER", true],
    ["MANAGER", "MANAGER", false],
    ["MANAGER", "OWNER", false],
    ["CASHIER", "STOCK_KEEPER", false],
    ["STOCK_KEEPER", "CASHIER", false],
    ["CASHIER", "MANAGER", false],
    ["CASHIER", "OWNER", false],
  ] as const)("%s above %s: %s", (role, other, above) => {
    expect(outranks(role, other)).toBe(above);
  });
});

describe("staff input", () => {
  const invite = {
    allBranches: true,
    branchIds: [],
    name: "Kofi Mensah",
    phone: "024 412 3456",
    role: "CASHIER",
  };

  it("normalises the phone and refuses an Owner by invitation", () => {
    expect(zInviteStaff.parse(invite).phone).toBe("+233244123456");
    expect(zInviteStaff.safeParse({ ...invite, role: "OWNER" }).success).toBe(
      false,
    );
  });

  it("needs a branch named when the scope is not all branches", () => {
    expect(scopeIsValid({ allBranches: true, branchIds: [] })).toBe(true);
    expect(scopeIsValid({ allBranches: false, branchIds: [] })).toBe(false);
  });

  it.each(["482915", "100200", "246813"])("accepts the PIN %s", (pin) => {
    expect(zPin.safeParse(pin).success).toBe(true);
  });

  it.each([
    "111111",
    "000000",
    "123456",
    "654321",
    "345678",
    "12345",
    "12345a",
  ])("refuses the PIN %s", (pin) => {
    expect(zPin.safeParse(pin).success).toBe(false);
  });
});
