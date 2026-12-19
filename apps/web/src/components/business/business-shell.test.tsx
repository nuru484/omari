import type { MemberRole, MembershipView } from "@omari/core";
import { describe, expect, it } from "vitest";

import { standingNotice, tabsFor } from "./business-shell";

const member = (role: MemberRole): MembershipView => ({
  businessId: "b1",
  hasPin: true,
  membershipId: "m1",
  name: "Adwoa's Provisions",
  role,
  standing: "OPEN",
  status: "APPROVED",
  verificationDueAt: "2026-12-22T10:00:00.000Z",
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

describe("what a member is told about where the business stands", () => {
  const owner = member("OWNER");

  it("is nothing for a verified business, and nothing to staff while the details are not due", () => {
    expect(standingNotice(owner)).toBeNull();
    expect(
      standingNotice({ ...member("CASHIER"), status: "DRAFT" }),
    ).toBeNull();
  });

  it("gives the owner the day the verification details are due", () => {
    expect(standingNotice({ ...owner, status: "DRAFT" })).toMatch(
      /by Tuesday,? 22 December to keep selling/,
    );
  });

  it("tells everyone when selling has stopped", () => {
    const stopped = { ...member("CASHIER"), status: "DRAFT" } as const;
    expect(standingNotice({ ...stopped, standing: "VERIFY" })).toMatch(
      /Selling is paused/,
    );
    expect(
      standingNotice({ ...stopped, standing: "REJECTED", status: "REJECTED" }),
    ).toMatch(/could not verify/);
  });
});
