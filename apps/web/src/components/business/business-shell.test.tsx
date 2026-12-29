import { type MemberRole, type MembershipView, usualAccess } from "@omari/core";
import { describe, expect, it } from "vitest";

import { currentPage } from "@/components/app-shell";

import {
  menuFor,
  settingsFor,
  standingNotice,
  tabsFor,
} from "./business-shell";

const member = (role: MemberRole): MembershipView => ({
  businessId: "b1",
  hasPin: true,
  membershipId: "m1",
  myName: null,
  name: "Adwoa's Provisions",
  permissions: usualAccess(role),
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
      ["Shop QR", "Shop QR"],
      ["Sales and reports", "Sell", "Sales", "Needs attention", "Reports"],
      ["Items", "Products", "Categories"],
      [
        "Stock",
        "Stock levels",
        "Receipts",
        "Suppliers",
        "Transfers",
        "Stocktakes",
        "Expiry",
        "Movements",
      ],
      [
        "Customers",
        "Customers",
        "Customer invoices",
        "Credit book",
        "Messages",
        "SMS balance",
      ],
      ["Money", "Expenses", "Payouts", "Payout wallet", "Payment account"],
      ["Team and branches", "Staff", "Roles", "Branches"],
      ["Support", "Support"],
    ]);
  });

  it("shows recipes to a shop that makes things to order", () => {
    const pages = tabsFor({ ...member("OWNER"), madeToOrder: true });
    expect(pages.map((page) => page.label)).toContain("Recipes");
  });

  it("gives payment problems their own line only to a role that may not confirm sales", () => {
    const manager = member("MANAGER");
    const pages = (permissions: MembershipView["permissions"]) =>
      menuFor({ ...manager, permissions })
        .flatMap((group) => group.pages)
        .filter((page) => page.label === "Needs attention")
        .map((page) => page.href);
    expect(pages(manager.permissions)).toEqual(["sales/attention"]);
    expect(
      pages(
        manager.permissions.filter((one) => one !== "sale.approve_override"),
      ),
    ).toEqual(["issues"]);
  });

  it("opens the settings from the person's own menu, by what they may change", () => {
    const settings = (role: MemberRole) =>
      settingsFor(member(role)).map((page) => page.label);
    expect(settings("OWNER")).toEqual([
      "Branding",
      "Text messages",
      "Tax",
      "Features",
      "Plan and billing",
      "Audit trail",
    ]);
    expect(settings("MANAGER")).toEqual(["Text messages"]);
    expect(settings("CASHIER")).toEqual([]);
  });

  it("keeps the payout wallet from a Manager", () => {
    const shown = labels("MANAGER");
    expect(shown).not.toContain("Payout wallet");
    expect(shown).toEqual(expect.arrayContaining(["Staff", "Payouts"]));
  });

  it("shows a Cashier and a Stock keeper only what they may see", () => {
    expect(labels("CASHIER")).toEqual([
      "Home",
      "Shop QR",
      "Sell",
      "Sales",
      "Reports",
      "Products",
      "Categories",
      "Stock levels",
      "Receipts",
      "Suppliers",
      "Transfers",
      "Stocktakes",
      "Expiry",
      "Movements",
      "Customers",
      "Credit book",
      "Branches",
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
