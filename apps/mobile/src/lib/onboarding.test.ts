import {
  localPhone,
  type MembershipView,
  type OnboardingView,
} from "@omari/core";
import { describe, expect, it } from "vitest";

import { placeFor, stepSummary } from "./onboarding";

const member = (
  businessId: string,
  status: MembershipView["status"],
): MembershipView => ({
  businessId,
  hasPin: true,
  membershipId: `m-${businessId}`,
  name: businessId,
  role: "OWNER",
  status,
});

describe("placeFor", () => {
  it("starts a new application for a person with no business", () => {
    expect(placeFor([])).toEqual({ businessId: null, place: "APPLY" });
  });

  it.each([
    "DRAFT",
    "SUBMITTED",
    "IN_REVIEW",
    "NEEDS_INFO",
    "REJECTED",
  ] as const)(
    "keeps a person whose business is %s on its application",
    (status) => {
      expect(placeFor([member("b1", status)])).toEqual({
        businessId: "b1",
        place: "APPLY",
      });
    },
  );

  it.each(["APPROVED", "SUSPENDED"] as const)(
    "opens the counter once a business is %s",
    (status) => {
      expect(placeFor([member("b1", status)])).toEqual({
        businessId: "b1",
        place: "HOME",
      });
    },
  );

  it("opens the counter for the approved business even while a newer application waits", () => {
    expect(
      placeFor([member("new", "DRAFT"), member("old", "APPROVED")]),
    ).toEqual({ businessId: "old", place: "HOME" });
  });

  it("continues the newest application, and passes over a closed business", () => {
    expect(
      placeFor([member("newest", "DRAFT"), member("older", "REJECTED")]),
    ).toEqual({ businessId: "newest", place: "APPLY" });
    expect(placeFor([member("gone", "CLOSED")])).toEqual({
      businessId: null,
      place: "APPLY",
    });
  });
});

describe("stepSummary", () => {
  const empty: OnboardingView = {
    branch: null,
    business: {
      category: "MARKET",
      id: "b1",
      name: "Adwoa's Provisions",
      registration: "INFORMAL",
      status: "DRAFT",
      tin: null,
    },
    documents: [],
    editable: [],
    ghanaCard: null,
    missing: [],
    reviewNote: null,
    submittedAt: null,
    wallet: null,
  };
  const line = (step: Parameters<typeof stepSummary>[0], view = empty) =>
    stepSummary(step, view, localPhone);

  it("says nothing for a step with nothing in it yet", () => {
    expect(line("BRANCH")).toBeNull();
    expect(line("GHANA_CARD")).toBeNull();
    expect(line("SELFIE")).toBeNull();
    expect(line("DOCUMENTS")).toBeNull();
    expect(line("WALLET")).toBeNull();
  });

  it("puts the business in plain words", () => {
    expect(line("DETAILS")).toBe(
      "Adwoa's Provisions, Market trader, Not registered",
    );
  });

  it("shows the masked card number and how many photos are in", () => {
    expect(
      line("GHANA_CARD", {
        ...empty,
        documents: ["GHANA_CARD_FRONT"],
        ghanaCard: "GHA-******789-0",
      }),
    ).toBe("GHA-******789-0, 1 of 2 photos added");
  });

  it("shows a registered business's TIN and certificate", () => {
    const registered = {
      ...empty,
      business: {
        ...empty.business,
        registration: "REGISTERED" as const,
        tin: "C0003168921",
      },
    };
    expect(line("DOCUMENTS", registered)).toBe("TIN C0003168921");
    expect(
      line("DOCUMENTS", { ...registered, documents: ["CERTIFICATE"] }),
    ).toBe("TIN C0003168921, certificate added");
  });

  it("says when a wallet still waits for its code", () => {
    const wallet = {
      msisdn: "+233241234567",
      network: "TELECEL" as const,
      verified: false,
    };
    expect(line("WALLET", { ...empty, wallet })).toBe(
      "Telecel 024 123 4567, not confirmed yet",
    );
    expect(
      line("WALLET", { ...empty, wallet: { ...wallet, verified: true } }),
    ).toBe("Telecel 024 123 4567");
  });
});
