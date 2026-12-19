import { expect, test } from "vitest";

import { cedis, percent } from "./offers-api";

test("a price reads as cedis, with pesewas only when there are some", () => {
  expect(cedis("0")).toBe("GHS 0");
  expect(cedis("2000")).toBe("GHS 20");
  expect(cedis("14950")).toBe("GHS 149.50");
  expect(cedis("200000")).toBe("GHS 2,000");
});

test("a fee reads as a percentage", () => {
  expect(percent(150)).toBe("1.5%");
  expect(percent(100)).toBe("1%");
  expect(percent(0)).toBe("0%");
});
