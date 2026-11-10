import { describe, expect, it } from "vitest";

import { ApiError } from "./api";
import {
  failureCode,
  failureText,
  localPhone,
  passwordError,
  phoneError,
  secondsUntil,
} from "./auth-form";

describe("sign-in form rules", () => {
  it("accepts a Ghana number however it is typed, and refuses others", () => {
    expect(phoneError("024 123 4567")).toBeUndefined();
    expect(phoneError("+233241234567")).toBeUndefined();
    expect(phoneError("024 123 456")).toMatch(/Ghana phone number/);
    expect(phoneError("")).toMatch(/Ghana phone number/);
  });

  it("says which password rule is not met", () => {
    expect(passwordError("kofi1234")).toBeUndefined();
    expect(passwordError("kofi1")).toBe("Use at least 8 characters.");
    expect(passwordError("kofikofi")).toBe(
      "Use letters and at least one number.",
    );
  });

  it("shows a number the way people say it", () => {
    expect(localPhone("+233241234567")).toBe("024 123 4567");
  });

  it("counts whole seconds down to zero and stops there", () => {
    const now = Date.parse("2026-11-10T10:00:00Z");
    expect(secondsUntil("2026-11-10T10:00:59.200Z", now)).toBe(60);
    expect(secondsUntil("2026-11-10T10:00:00Z", now)).toBe(0);
    expect(secondsUntil("2026-11-10T09:59:00Z", now)).toBe(0);
  });

  it("words a failure for a screen where nothing works offline", () => {
    const offline = new ApiError(
      0,
      "OFFLINE",
      "No internet. Cash and credit sales still work.",
    );
    const wrong = new ApiError(
      422,
      "OTP_INVALID",
      "That code is not right. Check it and try again.",
    );

    expect(failureText(offline)).toBe("No internet. Connect and try again.");
    expect(failureText(wrong)).toBe(wrong.message);
    expect(failureText(new Error("boom"))).toBe(
      "Something went wrong. Try again.",
    );
    expect(failureCode(wrong)).toBe("OTP_INVALID");
    expect(failureCode(new Error("boom"))).toBeUndefined();
  });
});
