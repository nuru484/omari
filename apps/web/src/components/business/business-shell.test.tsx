import type { MemberRole, MembershipView } from "@omari/core";
import { describe, expect, it } from "vitest";

import { tabsFor } from "./business-shell";

const member = (role: MemberRole): MembershipView => ({
  businessId: "b1",
  hasPin: true,
  membershipId: "m1",
  name: "Adwoa's Provisions",
  role,
  status: "APPROVED",
});
const labels = (role: MemberRole) => tabsFor(member(role)).map((t) => t.label);

describe("the tabs of a business", () => {
  it("show an Owner and a Manager staff, branches and phones, and the Owner the audit trail", () => {
    expect(labels("OWNER")).toEqual([
      "Home",
      "Sales",
      "Stock",
      "Products",
      "Customers",
      "Messages",
      "Reports",
      "Expenses",
      "Payouts",
      "Payment issues",
      "Staff",
      "Branches",
      "Phones",
      "Payout wallet",
      "Plan and billing",
      "Tax",
      "Bank access",
      "Audit trail",
      "Help",
    ]);
    expect(labels("MANAGER")).toEqual([
      "Home",
      "Sales",
      "Stock",
      "Products",
      "Customers",
      "Messages",
      "Reports",
      "Expenses",
      "Payouts",
      "Payment issues",
      "Staff",
      "Branches",
      "Phones",
      "Help",
    ]);
  });

  it("show a Cashier and a Stock keeper only what they may see", () => {
    expect(labels("CASHIER")).toEqual([
      "Home",
      "Sales",
      "Stock",
      "Products",
      "Customers",
      "Reports",
      "Branches",
      "Help",
    ]);
    expect(labels("STOCK_KEEPER")).toEqual([
      "Home",
      "Stock",
      "Products",
      "Reports",
      "Branches",
      "Help",
    ]);
  });
});
