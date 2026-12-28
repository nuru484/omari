import { describe, expect, it } from "vitest";

import { readStatementNumber, statementNumber } from "./statement";

describe("a statement's number", () => {
  it("is read however it was typed off the paper", () => {
    expect(statementNumber("7K4P92QXM3T0")).toBe("7K4P-92QX-M3T0");
    for (const typed of ["7K4P-92QX-M3T0", " 7k4p 92qx m3to ", "7K4P92QXM3TO"])
      expect(readStatementNumber(typed)).toBe("7K4P92QXM3T0");
    expect(readStatementNumber("lK4P92QXM3TI")).toBe("1K4P92QXM3T1");
  });

  it("is nothing when it cannot be one", () => {
    for (const typed of [
      "",
      "7K4P",
      "7K4P92QXM3T0A",
      "7K4P92QXM3T/",
      "U".repeat(12),
    ])
      expect(readStatementNumber(typed)).toBeNull();
  });
});
