import { describe, expect, it } from "vitest";

import {
  hashPassword,
  refuseWeak,
  verifyAgainstNothing,
  verifyPassword,
} from "./password";

describe("password hashing", () => {
  it("verifies the password it hashed, and no other", async () => {
    const hash = await hashPassword("kofi1234");

    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword("kofi1234", hash)).toBe(true);
    expect(await verifyPassword("kofi1235", hash)).toBe(false);
  });

  it("salts: the same password hashes differently each time", async () => {
    expect(await hashPassword("kofi1234")).not.toBe(
      await hashPassword("kofi1234"),
    );
  });

  it("refuses a hash it cannot read rather than throwing", async () => {
    expect(await verifyPassword("kofi1234", "plain")).toBe(false);
    expect(await verifyAgainstNothing("kofi1234")).toBe(false);
  });
});

describe("refuseWeak", () => {
  const phone = "+233244123456";

  it.each([
    "password1",
    "Password1",
    "Password2026!",
    "omari@123",
    "1q2w3e4r5t",
    "0244123456a",
    "me+233244123456",
    "024-412-3456 x",
    "passwordpassword",
  ])("refuses %j", async (password) => {
    await expect(refuseWeak(password, phone)).rejects.toMatchObject({
      code: "PASSWORD_WEAK",
    });
  });

  it.each(["kofi1234", "blue kettle 7", "0244123457a", "omari-demo-2026"])(
    "lets %j through",
    async (password) => {
      await expect(refuseWeak(password, phone)).resolves.toBeUndefined();
    },
  );
});
