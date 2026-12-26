import { describe, expect, it } from "vitest";

import { reviewChecks } from "./review";

const at = (hour: number) =>
  `2026-12-22T${String(hour).padStart(2, "0")}:00:00.000Z`;
const photo = (
  kind: "CERTIFICATE" | "GHANA_CARD_FRONT" | "SELFIE",
  hour: number,
  current = true,
) => ({ current, kind, uploadedAt: at(hour) });

describe("the checks before approval", () => {
  it("ask for the business document only where there is one to check", () => {
    const kinds = (application: Parameters<typeof reviewChecks>[0]) =>
      reviewChecks(application).map(({ kind }) => kind);
    const none = { checks: [], documents: [] };
    expect(kinds({ ...none, registration: "INFORMAL" })).toEqual([
      "GHANA_CARD_READABLE",
      "SELFIE_MATCHES_CARD",
      "NAME_MATCHES_WALLET",
      "TRADING_PLACE_PLAUSIBLE",
    ]);
    expect(kinds({ ...none, registration: "REGISTERED" })).toContain(
      "BUSINESS_DOCUMENT_VALID",
    );
    expect(
      kinds({
        checks: [],
        documents: [photo("CERTIFICATE", 8)],
        registration: "INFORMAL",
      }),
    ).toContain("BUSINESS_DOCUMENT_VALID");
  });

  it("stand by the last word, and wait again once their photo is replaced", () => {
    const selfie = (documents: ReturnType<typeof photo>[]) =>
      reviewChecks({
        checks: [
          { at: at(10), kind: "SELFIE_MATCHES_CARD", passed: false },
          { at: at(11), kind: "SELFIE_MATCHES_CARD", passed: true },
        ],
        documents,
        registration: "INFORMAL",
      }).find(({ kind }) => kind === "SELFIE_MATCHES_CARD")?.standing;
    expect(selfie([photo("SELFIE", 9)])).toBe("PASSED");
    expect(selfie([photo("SELFIE", 12), photo("SELFIE", 9, false)])).toBe(
      "WAITING",
    );
    expect(selfie([photo("SELFIE", 9), photo("CERTIFICATE", 12)])).toBe(
      "PASSED",
    );
  });
});
