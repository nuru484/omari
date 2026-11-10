import { describe, expect, it } from "vitest";

import { linkAmount, owesLine, repaymentMessage, repaymentUrl } from "./credit";

describe("what a customer owes", () => {
  it("is said plainly, either way round", () => {
    expect(owesLine("15000")).toBe("Owes GHS 150.00");
    expect(owesLine("0")).toBe("Owes nothing");
    expect(owesLine("-2500")).toBe("Is owed GHS 25.00 by the shop");
  });
});

describe("a repayment link", () => {
  const link = {
    amount: "15000",
    expiresAt: "2026-11-17T10:00:00.000Z",
    number: "R-482913",
    path: "/pay/0123456789abcdefghijkl",
    state: "WAITING" as const,
  };

  it("opens the web app's own address", () => {
    expect(repaymentUrl("https://omari.example/pay", link.path)).toBe(
      "https://omari.example/pay/0123456789abcdefghijkl",
    );
  });

  it("is sent with who is asking, how much, and that no PIN is asked for", () => {
    const url = repaymentUrl("https://omari.example/pay", link.path);
    expect(repaymentMessage("Hafsa Stores", link, url)).toBe(
      "Hafsa Stores: you can pay GHS 150.00 of what you owe by mobile money here: https://omari.example/pay/0123456789abcdefghijkl (reference R-482913). Omari never asks for your PIN.",
    );
  });

  it("is for all that is owed unless a smaller amount is typed", () => {
    expect(linkAmount("", "15000")).toBeUndefined();
    expect(linkAmount(" 50 ", "15000")).toBe("5000");
    expect(linkAmount("150", "15000")).toBe("15000");
    expect(linkAmount("150.01", "15000")).toBeNull();
    expect(linkAmount("0", "15000")).toBeNull();
    expect(linkAmount("abc", "15000")).toBeNull();
  });
});
