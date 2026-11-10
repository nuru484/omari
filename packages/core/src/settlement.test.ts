import { describe, expect, it } from "vitest";

import {
  canSettlementMove,
  maskWallet,
  SETTLEMENT_IN_FLIGHT,
  SETTLEMENT_STATUSES,
  zWalletDecision,
} from "./settlement";

describe("a settlement account's states", () => {
  const ALLOWED = [
    "PENDING_CODE>PENDING_REVIEW",
    "PENDING_CODE>CANCELLED",
    "PENDING_REVIEW>COOLING",
    "PENDING_REVIEW>REJECTED",
    "PENDING_REVIEW>CANCELLED",
    "COOLING>ACTIVE",
    "COOLING>CANCELLED",
    "ACTIVE>RETIRING",
    "RETIRING>RETIRED",
  ];

  it("allow exactly the moves of the design, pair by pair", () => {
    for (const from of SETTLEMENT_STATUSES)
      for (const to of SETTLEMENT_STATUSES)
        expect([from, to, canSettlementMove(from, to)]).toEqual([
          from,
          to,
          ALLOWED.includes(`${from}>${to}`),
        ]);
  });

  it("never go back to taking payments once retiring, and never skip the review or the wait", () => {
    expect(canSettlementMove("RETIRING", "ACTIVE")).toBe(false);
    expect(canSettlementMove("PENDING_CODE", "ACTIVE")).toBe(false);
    expect(canSettlementMove("PENDING_REVIEW", "ACTIVE")).toBe(false);
    expect(SETTLEMENT_IN_FLIGHT).toEqual([
      "PENDING_CODE",
      "PENDING_REVIEW",
      "COOLING",
    ]);
  });
});

describe("a wallet as it is shown and sent", () => {
  it("is masked to its first three and last four digits", () => {
    expect(maskWallet("+233241234567")).toBe("024 *** 4567");
  });

  it("takes a decision with its reason tidied", () => {
    expect(
      zWalletDecision.parse({ approve: false, reason: "  Name   differs " }),
    ).toEqual({ approve: false, reason: "Name differs" });
  });
});
