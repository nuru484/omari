import type { CurrentDevice } from "@omari/core";
import { describe, expect, it } from "vitest";

import { setupStep } from "./manage";

const device = (change: Partial<CurrentDevice> = {}): CurrentDevice => ({
  branchId: "br1",
  businessId: "b1",
  code: "K7",
  id: "d1",
  name: "Till",
  status: "ACTIVE",
  ...change,
});
const member = { businessId: "b1", hasPin: true };

describe("setupStep", () => {
  it("asks first for a PIN to lock the phone with", () => {
    expect(setupStep({ ...member, hasPin: false }, device())).toBe("PIN");
  });

  it("asks for the phone's branch when it is not at one of this business", () => {
    expect(setupStep(member, null)).toBe("PHONE");
    // Registered, but for another business of the same person.
    expect(setupStep(member, device({ businessId: "b2" }))).toBe("PHONE");
  });

  it("is ready once the phone is active, and not while an older one still waits", () => {
    expect(setupStep(member, device({ status: "PENDING" }))).toBe("PHONE");
    expect(setupStep(member, device())).toBe("READY");
  });
});
