import { describe, expect, it } from "vitest";

import {
  type ApplicationFacts,
  BUSINESS_STATUSES,
  businessStanding,
  type BusinessStatus,
  canBusinessMove,
  digitalAddressPlace,
  editableSteps,
  maskGhanaCard,
  missingSteps,
  ONBOARDING_STEPS,
  stepOfDocument,
  zDigitalAddress,
  zGeoPoint,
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
  // A business trades before it is verified, so Omari can stop one early.
  ["DRAFT", "REJECTED"],
  ["SUBMITTED", "REJECTED"],
  ["NEEDS_INFO", "REJECTED"],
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
    expect(LEGAL).toHaveLength(16);
  });
});

describe("businessStanding", () => {
  const due = new Date("2026-12-22T10:00:00Z");
  const before = new Date("2026-12-22T09:59:59Z");
  const after = new Date("2026-12-22T10:00:00Z");

  it("lets a new business trade until its verification falls due", () => {
    expect(businessStanding("DRAFT", due, before)).toBe("OPEN");
    expect(businessStanding("DRAFT", due.toISOString(), before)).toBe("OPEN");
  });

  it("stops a business that sent nothing by the due day", () => {
    expect(businessStanding("DRAFT", due, after)).toBe("VERIFY");
  });

  it.each(["SUBMITTED", "IN_REVIEW", "NEEDS_INFO", "APPROVED"] as const)(
    "keeps a %s business trading whatever the day",
    (status) => {
      expect(businessStanding(status, due, after)).toBe("OPEN");
    },
  );

  it.each(["REJECTED", "SUSPENDED", "CLOSED"] as const)(
    "stops a %s business",
    (status) => {
      expect(businessStanding(status, due, before)).toBe(status);
    },
  );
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
    // Typed with no dashes, or with spaces for them: the same number.
    expect(zGhanaCard.parse("gha1234567890")).toBe("GHA-123456789-0");
    expect(zGhanaCard.parse("GHA 123456789 0")).toBe("GHA-123456789-0");
    expect(maskGhanaCard("GHA-123456789-0")).toBe("GHA-******789-0");
  });

  it.each([
    "GHA-12345678-0",
    "GHA-1234567890-1",
    "GHB-123456789-0",
    "GHA-12345678A-0",
    "GHA-123456789",
    "GHA--123456789-0",
    "GHA-000000000-0",
    "GHA-777777777-7",
    "123456789",
    "0241234567",
    "",
  ])("refuses the card number %j", (text) => {
    expect(zGhanaCard.safeParse(text).success).toBe(false);
  });

  it("reads a TIN in either form", () => {
    expect(zTin.parse("c0003168921")).toBe("C0003168921");
    expect(zTin.parse("P00 1234567 9")).toBe("P0012345679");
    expect(zTin.parse("GHA-123456789-0")).toBe("GHA-123456789-0");
  });

  it.each([
    "12345",
    // The last character checks the rest: one digit out is caught.
    "C0003168923",
    "C0003168912",
    // Not a kind of taxpayer.
    "A0003168921",
    "C1103168921",
    "C000316892",
  ])("refuses the TIN %j", (text) => {
    expect(zTin.safeParse(text).success).toBe(false);
  });

  it("reads a digital address however it is typed", () => {
    expect(zDigitalAddress.parse("ga-183-8164")).toBe("GA-183-8164");
    expect(zDigitalAddress.parse("GA1838164")).toBe("GA-183-8164");
    expect(zDigitalAddress.parse("ek 0012 3456")).toBe("EK-0012-3456");
    expect(zDigitalAddress.parse("a2-045-1234")).toBe("A2-045-1234");
  });

  it.each([
    "Accra",
    // No region of Ghana starts a code with these letters.
    "LA-183-8164",
    "ZZ-183-8164",
    "GA-18-8164",
    "GA-183-816",
    "GA-18345-8164",
    "G1-183-8164",
    "GA-183-8164-1",
    "0241234567",
  ])("refuses the digital address %j", (text) => {
    expect(zDigitalAddress.safeParse(text).success).toBe(false);
  });

  it("says where a digital address is", () => {
    expect(digitalAddressPlace("GA-183-8164")).toEqual({
      district: "Accra Metropolitan District",
      region: "Greater Accra",
    });
    // A district the list does not know still has its region.
    expect(digitalAddressPlace("G9-183-8164")).toEqual({
      district: null,
      region: "Greater Accra",
    });
    expect(digitalAddressPlace("NT-0003-1234")?.region).toBe(
      "Northern, North East or Savannah",
    );
    expect(digitalAddressPlace("nonsense")).toBeNull();
  });

  it("puts each document under the step that asks for it", () => {
    expect(stepOfDocument("GHANA_CARD_BACK")).toBe("GHANA_CARD");
    expect(stepOfDocument("SELFIE")).toBe("SELFIE");
    expect(stepOfDocument("CERTIFICATE")).toBe("DOCUMENTS");
    expect(stepOfDocument("TRADING_PLACE")).toBe("DOCUMENTS");
  });
});

describe("a point on the ground", () => {
  it("keeps a point in Ghana, to six places", () => {
    expect(
      zGeoPoint.parse({ latitude: 5.5502341234, longitude: -0.2174219876 }),
    ).toEqual({ latitude: 5.550234, longitude: -0.217422 });
  });

  it.each([
    // London, Lagos, and nowhere.
    { latitude: 51.5, longitude: -0.12 },
    { latitude: 6.52, longitude: 3.37 },
    { latitude: 0, longitude: 0 },
  ])("refuses a point outside Ghana: %j", (point) => {
    expect(zGeoPoint.safeParse(point).success).toBe(false);
  });
});
