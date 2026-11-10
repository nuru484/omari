import { describe, expect, it } from "vitest";

import {
  base32,
  newTotpSecret,
  totpCode,
  totpStep,
  totpUri,
  verifyTotp,
} from "./totp";

// RFC 6238, Appendix B: the SHA-1 secret is the ASCII "12345678901234567890".
const SECRET = base32(new TextEncoder().encode("12345678901234567890"));

describe("TOTP", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("gives the RFC's code at %i seconds", (seconds, code) => {
    // The RFC lists eight digits; six are its last six.
    expect(totpCode(SECRET, totpStep(seconds * 1000))).toBe(code);
  });

  it("writes a secret in base32", () => {
    expect(SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(newTotpSecret()).not.toBe(newTotpSecret());
  });

  it("accepts the code of this step and of the one either side, and names the step", () => {
    const at = 1_111_111_111_000;
    const now = totpStep(at);

    expect(verifyTotp(SECRET, totpCode(SECRET, now), at)).toBe(now);
    expect(verifyTotp(SECRET, totpCode(SECRET, now - 1), at)).toBe(now - 1);
    expect(verifyTotp(SECRET, totpCode(SECRET, now + 1), at)).toBe(now + 1);
  });

  it("refuses a code two steps away, a wrong one, and one that is not six digits", () => {
    const at = 1_111_111_111_000;
    const now = totpStep(at);

    expect(verifyTotp(SECRET, totpCode(SECRET, now - 2), at)).toBeNull();
    expect(verifyTotp(SECRET, totpCode(SECRET, now + 2), at)).toBeNull();
    expect(verifyTotp(SECRET, "000000", at)).toBeNull();
    expect(verifyTotp(SECRET, "05047", at)).toBeNull();
    expect(verifyTotp(SECRET, "", at)).toBeNull();
  });

  it("builds the address an authenticator app adds the account from", () => {
    expect(totpUri(SECRET, "ama@omari.test", "Omari Console")).toBe(
      `otpauth://totp/Omari%20Console%3Aama%40omari.test?secret=${SECRET}&issuer=Omari%20Console&algorithm=SHA1&digits=6&period=30`,
    );
  });
});
