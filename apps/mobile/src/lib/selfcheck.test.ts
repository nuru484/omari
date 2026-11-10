import { describe, expect, it } from "vitest";

import { coreChecks } from "./selfcheck";

describe("coreChecks", () => {
  it("pass in Node, so a failure on the phone is the phone's engine", () => {
    const results = coreChecks();
    expect(results.length).toBeGreaterThan(5);
    expect(results.filter((check) => !check.ok)).toEqual([]);
  });
});
