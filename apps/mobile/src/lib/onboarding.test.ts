import { usualAccess } from "@omari/core";
import { type MembershipView, type OnboardingView } from "@omari/core";
import { describe, expect, it } from "vitest";

import { placeFor, stepSummary, verifyNotice } from "./onboarding";

const NOW = new Date("2026-12-19T10:00:00Z");
const SOON = "2026-12-22T10:00:00.000Z";
const PAST = "2026-12-19T09:59:59.000Z";

const member = (
  businessId: string,
  status: MembershipView["status"],
  verificationDueAt = SOON,
): MembershipView => ({
  businessId,
  hasPin: true,
  membershipId: `m-${businessId}`,
  myName: null,
  name: businessId,
  permissions: usualAccess("OWNER"),
  role: "OWNER",
  // The phone works the standing out itself, by its own clock.
  standing: "OPEN",
  status,
  verificationDueAt,
});
const place = (...members: MembershipView[]) => placeFor(members, NOW);

describe("placeFor", () => {
  it("starts a business for a person with none", () => {
    expect(place()).toEqual({ businessId: null, place: "APPLY" });
  });

  it.each([
    "DRAFT",
    "SUBMITTED",
    "IN_REVIEW",
    "NEEDS_INFO",
    "APPROVED",
    "SUSPENDED",
  ] as const)("opens the counter for a business that is %s", (status) => {
    expect(place(member("b1", status))).toEqual({
      businessId: "b1",
      place: "HOME",
    });
  });

  it("shuts the counter on the day the verification details fall due, and opens it once they are sent", () => {
    expect(place(member("b1", "DRAFT", PAST))).toEqual({
      businessId: "b1",
      place: "APPLY",
    });
    expect(place(member("b1", "SUBMITTED", PAST))).toEqual({
      businessId: "b1",
      place: "HOME",
    });
  });

  it("keeps a business Omari turned away off the counter", () => {
    expect(place(member("b1", "REJECTED"))).toEqual({
      businessId: "b1",
      place: "APPLY",
    });
  });

  it("opens the counter for the business that trades, whatever else the person owns", () => {
    expect(
      place(member("new", "DRAFT", PAST), member("old", "APPROVED")),
    ).toEqual({ businessId: "old", place: "HOME" });
  });

  it("passes over a closed business", () => {
    expect(place(member("gone", "CLOSED"))).toEqual({
      businessId: null,
      place: "APPLY",
    });
  });
});

describe("verifyNotice", () => {
  const notice = (m: MembershipView) => verifyNotice(m, NOW);

  it("counts the days an owner has left to send their details", () => {
    expect(notice(member("b1", "DRAFT"))).toBe(
      "Send your verification details within 3 days to keep selling.",
    );
    expect(notice(member("b1", "DRAFT", "2026-12-20T09:00:00.000Z"))).toBe(
      "Send your verification details today to keep selling.",
    );
  });

  it("says when Omari has asked for more, and nothing once the details are in or to staff", () => {
    expect(notice(member("b1", "NEEDS_INFO"))).toMatch(/a little more/);
    expect(notice(member("b1", "SUBMITTED"))).toBeNull();
    expect(notice(member("b1", "APPROVED"))).toBeNull();
    expect(notice({ ...member("b1", "DRAFT"), role: "CASHIER" })).toBeNull();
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
    stepSummary(step, view);

  it("says nothing for a step with nothing in it yet", () => {
    expect(line("BRANCH")).toBeNull();
    expect(line("GHANA_CARD")).toBeNull();
    expect(line("SELFIE")).toBeNull();
    expect(line("DOCUMENTS")).toBeNull();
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
});
