import type { MemberRole, MembershipView } from "@omari/core";
import { describe, expect, it } from "vitest";

import { currentPage } from "@/components/app-shell";

import { menuFor, standingNotice, tabsFor } from "./business-shell";

const member = (role: MemberRole): MembershipView => ({
  businessId: "b1",
  hasPin: true,
  membershipId: "m1",
  myName: null,
  name: "Adwoa's Provisions",
  role,
  standing: "OPEN",
  status: "APPROVED",
  verificationDueAt: "2026-12-22T10:00:00.000Z",
});
const labels = (role: MemberRole) => tabsFor(member(role)).map((t) => t.label);

describe("the menu of a business", () => {
  it("shows an Owner everything, under its headings", () => {
    expect(
      menuFor(member("OWNER")).map(({ label, pages }) => [
        label,
        ...pages.map((page) => page.label),
      ]),
    ).toEqual([
      ["Home", "Home"],
      ["Sales and reports", "Sales", "Needs attention", "Reports"],
      ["Items", "Products", "Categories", "Recipes"],
      [
        "Stock",
        "Stock levels",
        "Receipts",
        "Transfers",
        "Stocktakes",
        "Expiry",
        "Movements",
      ],
      ["Customers", "Customers", "Credit book", "Messages", "Buy texts"],
      ["Money", "Expenses", "Payouts", "Payment issues", "Payout wallet"],
      ["Team and branches", "Staff", "Branches", "Phones"],
      [
        "Settings",
        "Plan and billing",
        "Branding",
        "Tax",
        "Phone app",
        "Audit trail",
        "Profile",
      ],
      ["Support", "Support"],
    ]);
  });

  it("keeps the wallet, the plan, tax and the audit trail from a Manager", () => {
    const shown = labels("MANAGER");
    for (const kept of [
      "Payout wallet",
      "Plan and billing",
      "Branding",
      "Tax",
      "Phone app",
      "Audit trail",
    ])
      expect(shown).not.toContain(kept);
    expect(shown).toEqual(
      expect.arrayContaining(["Staff", "Phones", "Payouts", "Profile"]),
    );
  });

  it("shows a Cashier and a Stock keeper only what they may see", () => {
    expect(labels("CASHIER")).toEqual([
      "Home",
      "Sales",
      "Reports",
      "Products",
      "Categories",
      "Stock levels",
      "Receipts",
      "Transfers",
      "Stocktakes",
      "Expiry",
      "Movements",
      "Customers",
      "Credit book",
      "Branches",
      "Profile",
      "Support",
    ]);
    const keeper = labels("STOCK_KEEPER");
    for (const kept of ["Sales", "Customers", "Expenses", "Payouts", "Staff"])
      expect(keeper).not.toContain(kept);
    expect(keeper).toContain("Stock levels");
  });
});

describe("the page a person is on", () => {
  const icon = () => null;
  const groups = [
    {
      colour: "#000",
      icon: icon as never,
      items: [
        { href: "/b/stock", label: "Stock levels" },
        { href: "/b/stock/expiry", label: "Expiry" },
      ],
      label: "Stock",
    },
  ];

  it("is the longest address it sits under, and none outside the menu", () => {
    const at = (path: string) => currentPage(groups, path)?.item.label;
    expect(at("/b/stock")).toBe("Stock levels");
    expect(at("/b/stock/batches/1")).toBe("Stock levels");
    expect(at("/b/stock/expiry")).toBe("Expiry");
    expect(at("/b/stockroom")).toBeUndefined();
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
