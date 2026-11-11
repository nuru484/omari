import { describe, expect, it } from "vitest";

import {
  CONSENT_WORDING,
  consentWord,
  mayMarket,
  nextConsent,
  zConsentRecord,
} from "./consent";

const id = "01900000-0000-7000-8000-000000000001";

describe("where a customer stands after an act of consent", () => {
  it("opts them in only by an explicit act, and out at once", () => {
    expect(nextConsent("NONE", { granted: true, source: "PAYMENT_PAGE" })).toBe(
      "GRANTED",
    );
    expect(
      nextConsent("GRANTED", { granted: false, source: "STOP_LINK" }),
    ).toBe("WITHDRAWN");
    expect(nextConsent("NONE", { granted: false, source: "STAFF" })).toBe(
      "WITHDRAWN",
    );
    // They change their mind themselves: that is an explicit act.
    for (const source of [
      "PAYMENT_PAGE",
      "USSD",
      "STAFF",
      "STOP_LINK",
    ] as const)
      expect(nextConsent("WITHDRAWN", { granted: true, source })).toBe(
        "GRANTED",
      );
  });

  it("never lets a sheet override someone who said stop", () => {
    expect(nextConsent("WITHDRAWN", { granted: true, source: "IMPORT" })).toBe(
      "WITHDRAWN",
    );
    expect(nextConsent("NONE", { granted: true, source: "IMPORT" })).toBe(
      "GRANTED",
    );
  });

  it("INVARIANT (INV-10): only someone who stands as agreed may be sent marketing", () => {
    expect(mayMarket("GRANTED")).toBe(true);
    expect(mayMarket("NONE")).toBe(false);
    expect(mayMarket("WITHDRAWN")).toBe(false);
  });
});

describe("consent in words", () => {
  it("says where they stand and how it came about", () => {
    expect(consentWord({ source: "PAYMENT_PAGE", state: "GRANTED" })).toBe(
      "Agreed to messages, on the payment page",
    );
    expect(consentWord({ source: "STOP_LINK", state: "WITHDRAWN" })).toBe(
      "Asked to stop messages, by their stop link",
    );
    expect(consentWord({ source: null, state: "NONE" })).toBe(
      "Has not agreed to messages",
    );
    expect(CONSENT_WORDING.text("Adwoa's Shop")).toBe(
      "I agree to get offers and news from Adwoa's Shop by SMS. I can stop them at any time.",
    );
  });

  it("takes an agreement only with the wording it was to", () => {
    expect(
      zConsentRecord.safeParse({ agreed: true, id, wordingVersion: 1 }).success,
    ).toBe(true);
    expect(
      zConsentRecord.safeParse({ agreed: true, id, wordingVersion: null })
        .success,
    ).toBe(false);
    expect(
      zConsentRecord.safeParse({ agreed: false, id, wordingVersion: null })
        .success,
    ).toBe(true);
  });
});
