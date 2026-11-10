import { describe, expect, it } from "vitest";

import {
  branchScreen,
  confirmScreen,
  menuScreen,
  MOST_BRANCHES,
  optInScreen,
  SCREEN,
  typedAmount,
  USSD_MESSAGE_MAX,
  wrongAmountScreen,
} from "./menu";

const LONG =
  "Adwoa and Daughters Provisions and General Merchandise Enterprise of Makola Market, Accra Central, Greater Accra Region, with Branches in Kumasi and Tamale";

describe("USSD screens", () => {
  it("fit one message each, whatever the shop is called", () => {
    const screens = [
      ...Object.values(SCREEN),
      menuScreen(LONG),
      confirmScreen(9_999_999_99n, LONG),
      optInScreen(LONG),
      wrongAmountScreen(100n, 10_000_000n),
      branchScreen(Array.from({ length: 9 }, () => LONG)),
    ];
    for (const screen of screens) {
      expect(screen.length, screen).toBeLessThanOrEqual(USSD_MESSAGE_MAX);
      expect(screen, screen).not.toMatch(/[^\n\x20-\x7e]/);
    }
  });

  it("show a short name whole and the amount in cedis", () => {
    expect(menuScreen("Hafsa Stores")).toBe(
      "Hafsa Stores\n1 Pay a sale code\n2 Enter an amount\n0 Cancel",
    );
    expect(confirmScreen(9000n, "Hafsa Stores")).toBe(
      "Pay GHS 90.00 to Hafsa Stores?\n1 Yes\n2 No",
    );
    expect(optInScreen("Hafsa Stores")).toBe(
      "Get offers from Hafsa Stores by SMS?\n1 Yes\n2 No",
    );
    expect(wrongAmountScreen(100n, 200_000n)).toBe(
      "Amount must be between GHS 1.00 and GHS 2,000.00. Enter amount:",
    );
  });

  it("cut a long name with a full stop, keeping the choices", () => {
    const menu = menuScreen(LONG);
    expect(menu).toMatch(/^Adwoa and Daughters .*\.\n1 Pay a sale code/);
    expect(menu.endsWith("\n0 Cancel")).toBe(true);
    expect(confirmScreen(4500n, LONG)).toMatch(/\?\n1 Yes\n2 No$/);
  });

  it("number the branches, and list no more than fit", () => {
    expect(branchScreen(["Main shop", "Kejetia"])).toBe(
      "Which branch?\n1 Main shop\n2 Kejetia",
    );
    const many = branchScreen(
      Array.from({ length: 9 }, (_, n) => `B${String(n)}`),
    );
    expect(many.split("\n")).toHaveLength(MOST_BRANCHES + 1);
  });
});

describe("an amount typed on a keypad", () => {
  it("reads cedis, with or without pesewas", () => {
    expect(typedAmount("45")).toBe(4500n);
    expect(typedAmount(" 12.5 ")).toBe(1250n);
    expect(typedAmount("0.50")).toBe(50n);
  });

  it("refuses anything that is not a plain amount", () => {
    for (const text of [
      "",
      "abc",
      "-5",
      "1,000",
      "12.345",
      "1e3",
      "12.",
      "*1#",
    ])
      expect(typedAmount(text), text).toBeNull();
  });
});
