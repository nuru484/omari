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
const member = (hasPin = true) => ({ businessId: "b1", hasPin });

describe("setupStep", () => {
  it("asks for a PIN first, whatever the phone's state", () => {
    expect(setupStep(member(false), null)).toBe("PIN");
    expect(setupStep(member(false), device())).toBe("PIN");
  });

  it("asks for the phone to be put forward when it is not registered here", () => {
    expect(setupStep(member(), null)).toBe("PHONE");
    // Registered, but for another business of the same person.
    expect(setupStep(member(), device({ businessId: "b2" }))).toBe("PHONE");
  });

  it("waits while the phone is pending, and is ready once it is active", () => {
    expect(setupStep(member(), device({ status: "PENDING" }))).toBe("WAITING");
    expect(setupStep(member(), device())).toBe("READY");
  });
});
