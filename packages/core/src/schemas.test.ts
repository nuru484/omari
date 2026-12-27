import { describe, expect, it } from "vitest";

import { newId } from "./codes";
import { phoneSearch, zId, zMoney, zPhone, zQuantity } from "./schemas";

describe("phoneSearch", () => {
  it.each([
    ["0546488115", "546488115"],
    ["233546488115", "546488115"],
    ["+233546488115", "546488115"],
    ["+233 0546488115", "546488115"],
    ["00233 54 648", "54648"],
    ["054 648", "54648"],
    ["8115", "8115"],
    ["Ama", null],
    ["Shop 24", null],
    ["+233", null],
  ])("reads %j as part of a kept number", (typed, digits) => {
    expect(phoneSearch(typed)).toBe(digits);
  });
});

describe("zPhone", () => {
  it.each([
    ["0244123456", "+233244123456"],
    ["024 412 3456", "+233244123456"],
    ["024-412-3456", "+233244123456"],
    ["+233 24 412 3456", "+233244123456"],
    ["233244123456", "+233244123456"],
    ["00233244123456", "+233244123456"],
    ["(030) 123 4567", "+233301234567"],
    ["+233 0546488115", "+233546488115"],
    ["+233 (0) 54 648 8115", "+233546488115"],
    ["2330546488115", "+233546488115"],
    ["002330546488115", "+233546488115"],
    ["546488115", "+233546488115"],
    ["0551234567", "+233551234567"],
  ])("normalises %j to E.164", (input, e164) => {
    expect(zPhone.parse(input)).toBe(e164);
  });

  it.each([
    "",
    "024412345",
    "02441234567",
    "0144123456",
    "0644123456",
    "+234244123456",
    "+1 202 555 0100",
    "0244l23456",
    "phone",
  ])("refuses %j", (input) => {
    expect(zPhone.safeParse(input).success).toBe(false);
  });
});

describe("zMoney and zQuantity", () => {
  it("read wire strings into bigints", () => {
    expect(zMoney.parse("125050")).toBe(125_050n);
    expect(zQuantity.parse("-250")).toBe(-250n);
  });

  it.each([12.5, 125050, "12.50", "1e3", "", "05", null])(
    "refuse %j",
    (input) => {
      expect(zMoney.safeParse(input).success).toBe(false);
      expect(zQuantity.safeParse(input).success).toBe(false);
    },
  );

  it("refuses beyond int64", () => {
    expect(zMoney.safeParse("9223372036854775808").success).toBe(false);
  });
});

describe("zId", () => {
  it("takes UUIDv7 only", () => {
    expect(zId.safeParse(newId()).success).toBe(true);
    expect(zId.safeParse("0190a6d2-3b4c-4def-8123-456789abcdef").success).toBe(
      false,
    );
    expect(zId.safeParse("not-an-id").success).toBe(false);
  });
});
