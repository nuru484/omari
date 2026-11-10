import { describe, expect, it } from "vitest";

import {
  type ApplicationFacts,
  BUSINESS_STATUSES,
  type BusinessStatus,
  canBusinessMove,
  editableSteps,
  maskGhanaCard,
  missingSteps,
  ONBOARDING_STEPS,
  stepOfDocument,
  zDigitalAddress,
  zGhanaCard,
  zTin,
} from "./onboarding";

// Design 4.6, written out again here on purpose: a change to the table in
// the code must be made in two places to pass.
const LEGAL: [BusinessStatus, BusinessStatus][] = [
  ["DRAFT", "SUBMITTED"],
  ["SUBMITTED", "IN_REVIEW"],
  ["IN_REVIEW", "APPROVED"],
  ["IN_REVIEW", "NEEDS_INFO"],
  ["IN_REVIEW", "REJECTED"],
  ["NEEDS_INFO", "SUBMITTED"],
  ["APPROVED", "SUSPENDED"],
  ["SUSPENDED", "APPROVED"],
  ["APPROVED", "CLOSED"],
  // An application is withdrawn by closing it before any decision.
  ["DRAFT", "CLOSED"],
  ["SUBMITTED", "CLOSED"],
  ["IN_REVIEW", "CLOSED"],
  ["NEEDS_INFO", "CLOSED"],
];
const isLegal = (from: BusinessStatus, to: BusinessStatus) =>
  LEGAL.some(([a, b]) => a === from && b === to);
const PAIRS = BUSINESS_STATUSES.flatMap((from) =>
  BUSINESS_STATUSES.map((to) => [from, to] as const),
);

describe("business status moves", () => {
  it.each(PAIRS.filter(([from, to]) => isLegal(from, to)))(
    "allows %s to %s",
    (from, to) => {
      expect(canBusinessMove(from, to)).toBe(true);
    },
  );

  it.each(PAIRS.filter(([from, to]) => !isLegal(from, to)))(
    "refuses %s to %s",
    (from, to) => {
      expect(canBusinessMove(from, to)).toBe(false);
    },
  );

  it("covers every pair of statuses", () => {
    expect(PAIRS).toHaveLength(64);
    expect(LEGAL).toHaveLength(13);
  });
});

describe("missingSteps", () => {
  const complete: ApplicationFacts = {
    branch: { location: "Makola Market, shed 14" },
    documents: [
      "GHANA_CARD_FRONT",
      "GHANA_CARD_BACK",
      "SELFIE",
      "TRADING_PLACE",
    ],
    ghanaCard: true,
    registration: "INFORMAL",
    tin: false,
    walletVerified: true,
  };

  it("finds nothing missing in a complete informal application", () => {
    expect(missingSteps(complete)).toEqual([]);
  });

  it("lists every step but the details for a new application, in order", () => {
    expect(
      missingSteps({
        branch: null,
        documents: [],
        ghanaCard: false,
        registration: "INFORMAL",
        tin: false,
        walletVerified: false,
      }),
    ).toEqual(ONBOARDING_STEPS.filter((step) => step !== "DETAILS"));
  });

  it.each([
    ["no branch", { branch: null }, "BRANCH"],
    ["a branch with no location", { branch: { location: null } }, "BRANCH"],
    ["no card number", { ghanaCard: false }, "GHANA_CARD"],
    [
      "no back of the card",
      { documents: ["GHANA_CARD_FRONT", "SELFIE", "TRADING_PLACE"] },
      "GHANA_CARD",
    ],
    [
      "no selfie",
      { documents: ["GHANA_CARD_FRONT", "GHANA_CARD_BACK", "TRADING_PLACE"] },
      "SELFIE",
    ],
    [
      "no photo of the trading place",
      { documents: ["GHANA_CARD_FRONT", "GHANA_CARD_BACK", "SELFIE"] },
      "DOCUMENTS",
    ],
    ["an unconfirmed wallet", { walletVerified: false }, "WALLET"],
  ] as const)("is missing a step with %s", (_what, change, step) => {
    expect(missingSteps({ ...complete, ...change })).toEqual([step]);
  });

  it("asks a registered business for its certificate and TIN, not a trading place photo", () => {
    const registered = { ...complete, registration: "REGISTERED" as const };
    expect(missingSteps(registered)).toEqual(["DOCUMENTS"]);
    expect(
      missingSteps({
        ...registered,
        documents: [...complete.documents, "CERTIFICATE"],
      }),
    ).toEqual(["DOCUMENTS"]);
    expect(
      missingSteps({
        ...registered,
        documents: [
          "GHANA_CARD_FRONT",
          "GHANA_CARD_BACK",
          "SELFIE",
          "CERTIFICATE",
        ],
        tin: true,
      }),
    ).toEqual([]);
  });
});

describe("editableSteps", () => {
  it("opens every step in a draft", () => {
    expect(editableSteps("DRAFT", [])).toEqual([...ONBOARDING_STEPS]);
  });

  it("opens only what the reviewer reopened when more is asked for", () => {
    expect(editableSteps("NEEDS_INFO", ["SELFIE", "BRANCH"])).toEqual([
      "BRANCH",
      "SELFIE",
    ]);
  });

  it.each([
    "SUBMITTED",
    "IN_REVIEW",
    "REJECTED",
    "APPROVED",
    "SUSPENDED",
    "CLOSED",
  ] as const)("opens nothing once %s", (status) => {
    expect(editableSteps(status, [...ONBOARDING_STEPS])).toEqual([]);
  });
});

describe("identifiers", () => {
  it("reads a Ghana Card number however it is typed, and masks it", () => {
    expect(zGhanaCard.parse("gha-123456789-0")).toBe("GHA-123456789-0");
    expect(zGhanaCard.parse(" GHA-123456789-0 ")).toBe("GHA-123456789-0");
    expect(maskGhanaCard("GHA-123456789-0")).toBe("GHA-******789-0");
  });

  it.each(["GHA-12345678-0", "GHB-123456789-0", "123456789", ""])(
    "refuses the card number %j",
    (text) => {
      expect(zGhanaCard.safeParse(text).success).toBe(false);
    },
  );

  it("reads a TIN in either form", () => {
    expect(zTin.parse("c0003168923")).toBe("C0003168923");
    expect(zTin.parse("GHA-123456789-0")).toBe("GHA-123456789-0");
    expect(zTin.safeParse("12345").success).toBe(false);
  });

  it("reads a digital address", () => {
    expect(zDigitalAddress.parse("ga-183-8164")).toBe("GA-183-8164");
    expect(zDigitalAddress.safeParse("Accra").success).toBe(false);
  });

  it("puts each document under the step that asks for it", () => {
    expect(stepOfDocument("GHANA_CARD_BACK")).toBe("GHANA_CARD");
    expect(stepOfDocument("SELFIE")).toBe("SELFIE");
    expect(stepOfDocument("CERTIFICATE")).toBe("DOCUMENTS");
    expect(stepOfDocument("TRADING_PLACE")).toBe("DOCUMENTS");
  });
});
