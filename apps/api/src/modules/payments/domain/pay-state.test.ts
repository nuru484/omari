import { describe, expect, it } from "vitest";

import { payState } from "./pay-state";

const now = new Date("2026-11-10T12:00:00Z");
const later = new Date("2026-11-10T12:10:00Z");
const earlier = new Date("2026-11-10T11:59:00Z");
const waiting = { expiresAt: later, status: "AWAITING_PAYMENT" } as const;

describe("payState", () => {
  it("is payable until someone starts paying, then waiting while money may move", () => {
    expect(payState(waiting, null, now)).toBe("PAYABLE");
    for (const live of ["CREATED", "PENDING", "UNKNOWN"] as const)
      expect(payState(waiting, live, now)).toBe("WAITING");
  });

  it("says Paid only for a completed sale", () => {
    expect(
      payState({ expiresAt: later, status: "COMPLETED" }, "SUCCEEDED", now),
    ).toBe("PAID");
    // Money arrived but the sale could not be completed: never Paid, never retry.
    expect(payState(waiting, "SUCCEEDED", now)).toBe("WAITING");
  });

  it("offers another try only after the last one failed", () => {
    expect(payState(waiting, "FAILED", now)).toBe("FAILED");
  });

  it("expires when the time runs out, unless a payment is still live", () => {
    const late = { expiresAt: earlier, status: "AWAITING_PAYMENT" } as const;
    expect(payState(late, null, now)).toBe("EXPIRED");
    expect(payState(late, "FAILED", now)).toBe("EXPIRED");
    expect(payState(late, "PENDING", now)).toBe("WAITING");
    expect(payState({ expiresAt: null, status: "CANCELLED" }, null, now)).toBe(
      "EXPIRED",
    );
  });
});
