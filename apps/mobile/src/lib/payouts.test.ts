import { describe, expect, it } from "vitest";

import { issueAbout, payoutGap } from "./payouts";

describe("a payout against what its payments came to", () => {
  it("says nothing when they agree", () => {
    expect(payoutGap({ amount: "63022", expected: "63022" })).toBeNull();
  });

  it("says how much less or more, and that Omari is checking", () => {
    expect(payoutGap({ amount: "63022", expected: "66723" })).toBe(
      "GHS 37.01 less than its payments come to. Omari is checking.",
    );
    expect(payoutGap({ amount: "5700", expected: "5000" })).toBe(
      "GHS 7.00 more than its payments come to. Omari is checking.",
    );
  });
});

describe("what a payment issue is about", () => {
  it("names the amount and the sale, whichever it has", () => {
    const sale = { id: "s", number: "Q-780427", total: "23500" };
    expect(issueAbout({ amount: "23500", sale })).toBe(
      "GHS 235.00, sale Q-780427",
    );
    expect(issueAbout({ amount: "3300", sale: null })).toBe("GHS 33.00");
    expect(issueAbout({ amount: null, sale: null })).toBe("");
  });
});
