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
      "Products",
      "Stock",
      "Sales",
      "Reports",
      "Customers",
      "Messages",
      "Expenses",
      "Payouts",
      "Payment issues",
      "Staff",
      "Branches",
      "Phones",
      "Wallet",
      "Tax",
      "Audit trail",
    ]);
    expect(labels("MANAGER")).toEqual([
      "Products",
      "Stock",
      "Sales",
      "Reports",
      "Customers",
      "Messages",
      "Expenses",
      "Payouts",
      "Payment issues",
      "Staff",
      "Branches",
      "Phones",
    ]);
  });

  it("show a Cashier and a Stock keeper only what they may see", () => {
    expect(labels("CASHIER")).toEqual([
      "Products",
      "Stock",
      "Sales",
      "Reports",
      "Customers",
      "Branches",
    ]);
    expect(labels("STOCK_KEEPER")).toEqual([
      "Products",
      "Stock",
      "Reports",
      "Branches",
    ]);
  });
});
