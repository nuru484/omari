import { describe, expect, it } from "vitest";

import { zPassword, zSignIn, zSignUp } from "./identity";

describe("zPassword", () => {
  it.each(["kofi1234", "1234567a", "a long phrase with 1 number"])(
    "accepts %j",
    (password) => {
      expect(zPassword.parse(password)).toBe(password);
    },
  );

  it.each(["short1", "12345678", "onlyletters", `a1${"x".repeat(127)}`])(
    "refuses %j",
    (password) => {
      expect(zPassword.safeParse(password).success).toBe(false);
    },
  );
});

describe("zSignUp", () => {
  const good = {
    code: "123456",
    installationId: "0b0d3a52-0a55-4d0e-9d39-0c9f6f0a8f11",
    password: "kofi1234",
    phone: "024 412 3456",
  };

  it("normalises the phone number", () => {
    expect(zSignUp.parse(good).phone).toBe("+233244123456");
  });

  it.each([
    { ...good, code: "12345" },
    { ...good, code: "12345a" },
    { ...good, installationId: "phone-1" },
    { ...good, role: "OWNER" },
  ])("refuses %j", (input) => {
    expect(zSignUp.safeParse(input).success).toBe(false);
  });
});

describe("zSignIn", () => {
  it("does not apply today's password rules to an existing password", () => {
    const parsed = zSignIn.safeParse({
      installationId: "0b0d3a52-0a55-4d0e-9d39-0c9f6f0a8f11",
      password: "old",
      phone: "0244123456",
    });
    expect(parsed.success).toBe(true);
  });
});
