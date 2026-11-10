import { describe, expect, it } from "vitest";

import { movementWord, signed } from "./movements";

describe("the ledger's words", () => {
  it("signs a quantity, exactly", () => {
    expect(signed("72000")).toBe("+72");
    expect(signed("-2500")).toBe("-2.5");
    expect(signed("1234567")).toBe("+1,234.567");
  });

  it("names what happened", () => {
    expect(movementWord("RECEIPT")).toBe("Received");
    expect(movementWord("OPENING")).toBe("Opening stock");
  });
});
