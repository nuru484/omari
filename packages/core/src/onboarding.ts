import { z } from "zod";

import { zOtpCode } from "./identity";
import { PAYER_NETWORKS, type PayerNetwork } from "./payments";
import { zPhone } from "./schemas";

export const BUSINESS_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "IN_REVIEW",
  "NEEDS_INFO",
  "REJECTED",
  "APPROVED",
  "SUSPENDED",
  "CLOSED",
] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

/**
 * Every move a business may make (design 4.6). A move not listed is
 * forbidden; the database refuses it too.
 */
export const BUSINESS_TRANSITIONS: Record<
  BusinessStatus,
  readonly BusinessStatus[]
> = {
  APPROVED: ["SUSPENDED", "CLOSED"],
  CLOSED: [],
  // Closing before a decision withdraws the application.
  DRAFT: ["SUBMITTED", "CLOSED"],
  IN_REVIEW: ["APPROVED", "NEEDS_INFO", "REJECTED", "CLOSED"],
  NEEDS_INFO: ["SUBMITTED", "CLOSED"],
  REJECTED: [],
  SUBMITTED: ["IN_REVIEW", "CLOSED"],
  SUSPENDED: ["APPROVED"],
};

export const canBusinessMove = (
  from: BusinessStatus,
  to: BusinessStatus,
): boolean => BUSINESS_TRANSITIONS[from].includes(to);

export const BUSINESS_CATEGORIES = [
  "RETAIL",
  "PHARMACY",
  "MARKET",
  "FOOD",
  "OTHER",
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const BUSINESS_REGISTRATIONS = ["REGISTERED", "INFORMAL"] as const;
export type BusinessRegistration = (typeof BUSINESS_REGISTRATIONS)[number];

export const MEMBER_ROLES = [
  "OWNER",
  "MANAGER",
  "CASHIER",
  "STOCK_KEEPER",
] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const DOCUMENT_KINDS = [
  "GHANA_CARD_FRONT",
  "GHANA_CARD_BACK",
  "SELFIE",
  "CERTIFICATE",
  "TRADING_PLACE",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** The tasks of an application, one screen each, in the order they are asked. */
export const ONBOARDING_STEPS = [
  "DETAILS",
  "BRANCH",
  "GHANA_CARD",
  "SELFIE",
  "DOCUMENTS",
  "WALLET",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

const zName = z.string().trim().min(2).max(120);

export const zBusinessDetails = z.strictObject({
  category: z.enum(BUSINESS_CATEGORIES),
  name: zName,
  registration: z.enum(BUSINESS_REGISTRATIONS),
});

/** A GhanaPost digital address, such as GA-183-8164. */
export const zDigitalAddress = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}-\d{3,4}-\d{4}$/, "Not a GhanaPost digital address");

export const zFirstBranch = z.strictObject({
  digitalAddress: zDigitalAddress.nullable().optional(),
  location: z.string().trim().min(2).max(200),
  name: zName,
});

/** A Ghana Card personal identification number, as printed: GHA-123456789-0. */
export const zGhanaCard = z
  .string()
  .transform((text) => text.replace(/\s/g, "").toUpperCase())
  .pipe(z.string().regex(/^GHA-\d{9}-\d$/, "Not a Ghana Card number"));

export const zGhanaCardEntry = z.strictObject({ number: zGhanaCard });

/** A taxpayer identification number: a letter and ten digits, or a Ghana Card number. */
export const zTin = z
  .string()
  .transform((text) => text.replace(/\s/g, "").toUpperCase())
  .pipe(z.string().regex(/^([A-Z]\d{10}|GHA-\d{9}-\d)$/, "Not a TIN"));

export const zTinEntry = z.strictObject({ tin: zTin });

export const zWalletEntry = z.strictObject({
  msisdn: zPhone,
  network: z.enum(PAYER_NETWORKS),
});

export const zWalletVerify = z.strictObject({ code: zOtpCode });

export const zSubmitApplication = z.strictObject({
  /** The version of the terms the owner read and accepted. */
  termsVersion: z.string().min(1).max(20),
});

/** An application as its owner sees it. The Ghana Card number is masked. */
export interface OnboardingView {
  branch: {
    digitalAddress: null | string;
    location: null | string;
    name: string;
  } | null;
  business: {
    category: BusinessCategory;
    id: string;
    name: string;
    registration: BusinessRegistration;
    status: BusinessStatus;
    tin: null | string;
  };
  /** The kinds of document on file now. */
  documents: DocumentKind[];
  /** The steps that may be changed now. */
  editable: OnboardingStep[];
  ghanaCard: null | string;
  /** The steps still to finish before the application can be sent. */
  missing: OnboardingStep[];
  /** What the reviewer asked for, or why the application was not approved. */
  reviewNote: null | string;
  submittedAt: null | string;
  wallet: { msisdn: string; network: PayerNetwork; verified: boolean } | null;
}

/** What `missingSteps` needs to know of an application. */
export interface ApplicationFacts {
  branch: { location: null | string } | null;
  documents: readonly DocumentKind[];
  ghanaCard: boolean;
  registration: BusinessRegistration;
  tin: boolean;
  walletVerified: boolean;
}

/**
 * The steps an application has not finished (design 7.2). A registered
 * business shows its certificate and TIN; an informal one a photo of where
 * it trades.
 */
export function missingSteps(facts: ApplicationFacts): OnboardingStep[] {
  const has = (kind: DocumentKind) => facts.documents.includes(kind);
  const done: Record<OnboardingStep, boolean> = {
    BRANCH: Boolean(facts.branch?.location),
    DETAILS: true,
    DOCUMENTS:
      facts.registration === "REGISTERED"
        ? has("CERTIFICATE") && facts.tin
        : has("TRADING_PLACE"),
    GHANA_CARD:
      facts.ghanaCard && has("GHANA_CARD_FRONT") && has("GHANA_CARD_BACK"),
    SELFIE: has("SELFIE"),
    WALLET: facts.walletVerified,
  };
  return ONBOARDING_STEPS.filter((step) => !done[step]);
}

/**
 * The steps an owner may change in a status: all of them while drafting,
 * only those the reviewer reopened when more is asked for, none otherwise.
 */
export const editableSteps = (
  status: BusinessStatus,
  reopened: readonly OnboardingStep[],
): OnboardingStep[] =>
  status === "DRAFT"
    ? [...ONBOARDING_STEPS]
    : status === "NEEDS_INFO"
      ? ONBOARDING_STEPS.filter((step) => reopened.includes(step))
      : [];

/** The step a document belongs to, so reopening a step reopens its uploads. */
export const stepOfDocument = (kind: DocumentKind): OnboardingStep =>
  kind === "SELFIE"
    ? "SELFIE"
    : kind === "CERTIFICATE" || kind === "TRADING_PLACE"
      ? "DOCUMENTS"
      : "GHANA_CARD";

/** "GHA-123456789-0" as shown: "GHA-******789-0". */
export const maskGhanaCard = (number: string): string =>
  number.replace(/^(GHA-)\d{6}(\d{3}-\d)$/, "$1******$2");

/** A business a person belongs to, for choosing one and for the app's gate. */
export interface MembershipView {
  businessId: string;
  /** Whether the person has set the PIN that switches staff on a phone. */
  hasPin: boolean;
  /** Their membership's id: what a sale names as its seller. */
  membershipId: string;
  name: string;
  role: MemberRole;
  status: BusinessStatus;
}
