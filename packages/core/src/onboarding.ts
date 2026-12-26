import type { Permission } from "./staff";
import type { BrandingView } from "./branding";
import { z } from "zod";

import { GHANA_POST_DISTRICTS } from "./ghana-post-districts";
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
  // Closing before a decision withdraws the application. A business trades
  // before it is verified, so Omari can stop one at any point before a
  // decision: that is a rejection.
  DRAFT: ["SUBMITTED", "REJECTED", "CLOSED"],
  IN_REVIEW: ["APPROVED", "NEEDS_INFO", "REJECTED", "CLOSED"],
  NEEDS_INFO: ["SUBMITTED", "REJECTED", "CLOSED"],
  REJECTED: [],
  SUBMITTED: ["IN_REVIEW", "REJECTED", "CLOSED"],
  SUSPENDED: ["APPROVED"],
};

export const canBusinessMove = (
  from: BusinessStatus,
  to: BusinessStatus,
): boolean => BUSINESS_TRANSITIONS[from].includes(to);

/**
 * Where a business stands for trading (design 7.2, D13 as changed on 19 Dec
 * 2026). A business trades from the moment it signs up. `VERIFY`: its days
 * of grace ran out with no verification details sent, so it reads its
 * records and changes nothing until they are. Sending them opens it again
 * while Omari reviews; a rejection closes it for good.
 */
export const BUSINESS_STANDINGS = [
  "OPEN",
  "VERIFY",
  "REJECTED",
  "SUSPENDED",
  "CLOSED",
] as const;
export type BusinessStanding = (typeof BUSINESS_STANDINGS)[number];

export function businessStanding(
  status: BusinessStatus,
  verificationDueAt: Date | string,
  now: Date = new Date(),
): BusinessStanding {
  if (status === "DRAFT")
    return now < new Date(verificationDueAt) ? "OPEN" : "VERIFY";
  if (status === "REJECTED" || status === "SUSPENDED" || status === "CLOSED")
    return status;
  return "OPEN";
}

/** Whether a business may sell and change its records now. */
export const mayTrade = (standing: BusinessStanding): boolean =>
  standing === "OPEN";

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

/**
 * The tasks of an application, one screen each, in the order they are
 * asked. The payout wallet is not one of them: it is the number the owner
 * signed up with, in use from the first day (design 7.2, 7.12).
 */
export const ONBOARDING_STEPS = [
  "DETAILS",
  "BRANCH",
  "GHANA_CARD",
  "SELFIE",
  "DOCUMENTS",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

const zName = z.string().trim().min(2).max(120);

export const zBusinessDetails = z.strictObject({
  category: z.enum(BUSINESS_CATEGORIES),
  name: zName,
  registration: z.enum(BUSINESS_REGISTRATIONS),
});

/**
 * Starting a business: the whole of signing up after the phone's own code
 * (design 7.2). Mobile money is paid to the number the owner signed up
 * with, on the network named here; everything else is asked for later.
 */
export const zStartBusiness = z.strictObject({
  category: z.enum(BUSINESS_CATEGORIES),
  name: zName,
  network: z.enum(PAYER_NETWORKS),
  /** The version of the terms the owner read and accepted. */
  termsVersion: z.string().min(1).max(20),
});

// The first letter of a digital address is its region. The regions made
// in 2019 kept the letter of the region they were cut from.
const ADDRESS_REGIONS: Readonly<Record<string, string>> = {
  A: "Ashanti",
  B: "Bono, Bono East or Ahafo",
  C: "Central",
  E: "Eastern",
  G: "Greater Accra",
  N: "Northern, North East or Savannah",
  U: "Upper East",
  V: "Volta or Oti",
  W: "Western or Western North",
  X: "Upper West",
};
const ADDRESS = /^([ABCEGNUVWX][A-Z2-9])-?(\d{3,4})-?(\d{4})$/;

/**
 * A GhanaPost digital address, such as GA-183-8164: a region letter and a
 * district character, the postcode area (three or four digits), and the
 * four digits of the place itself. Read with or without its dashes.
 */
export const zDigitalAddress = z
  .string()
  .transform((text) => text.replace(/\s/g, "").toUpperCase())
  .pipe(z.string().regex(ADDRESS, "Not a GhanaPost digital address"))
  .transform((text) => text.replace(ADDRESS, "$1-$2-$3"));

/**
 * Where a digital address is, as far as the code itself says: its region,
 * and its district when the public list names it. Null for anything that
 * is not a digital address. The exact spot is GhanaPost's to say.
 */
export function digitalAddressPlace(
  text: string,
): { district: null | string; region: string } | null {
  const parsed = zDigitalAddress.safeParse(text);
  if (!parsed.success) return null;
  return {
    district: GHANA_POST_DISTRICTS[parsed.data.slice(0, 2)] ?? null,
    region: ADDRESS_REGIONS[parsed.data.charAt(0)] ?? "",
  };
}

/**
 * A point on the ground, as a phone or a browser gives its own position.
 * Kept to Ghana and a little past its borders, and to about a tenth of a
 * metre: more digits than that say nothing.
 */
export const zGeoPoint = z.strictObject({
  latitude: z
    .number()
    .min(4.5)
    .max(11.5)
    .transform((n) => Math.round(n * 1e6) / 1e6),
  longitude: z
    .number()
    .min(-3.5)
    .max(1.5)
    .transform((n) => Math.round(n * 1e6) / 1e6),
});
export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** A point on a map anyone can open: OpenStreetMap, which asks nothing for it. */
export const mapLink = ({ latitude, longitude }: GeoPoint): string =>
  `https://www.openstreetmap.org/?mlat=${String(latitude)}&mlon=${String(longitude)}#map=18/${String(latitude)}/${String(longitude)}`;

/** A place's name for a point, when the map service knows one. */
export interface PlaceNear {
  place: null | string;
}

export const zFirstBranch = z.strictObject({
  digitalAddress: zDigitalAddress.nullable().optional(),
  point: zGeoPoint.nullable().optional(),
  location: z.string().trim().min(2).max(200),
  name: zName,
});

const CARD = /^GHA-?(\d{9})-?(\d)$/;

/**
 * A Ghana Card personal identification number, as printed: GHA-123456789-0.
 * Read with or without its dashes. One digit nine times over is what a
 * person types to get past a form, and no card carries it. Whether the
 * number is a real person's is the identity check's to say (design 8.7).
 */
export const zGhanaCard = z
  .string()
  .transform((text) => text.replace(/\s/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .regex(CARD, "Not a Ghana Card number")
      .refine((text) => !/(\d)\1{8}/.test(text), "Not a Ghana Card number"),
  )
  .transform((text) => text.replace(CARD, "GHA-$1-$2"));

export const zGhanaCardEntry = z.strictObject({ number: zGhanaCard });

// The revenue authority's check: the nine digits after the letter, each
// times its place, summed and taken modulo 11; ten is written X.
const tinChecks = (tin: string): boolean => {
  let sum = 0;
  for (let at = 1; at <= 9; at += 1) sum += at * Number(tin.charAt(at));
  return tin.charAt(10) === (sum % 11 === 10 ? "X" : String(sum % 11));
};

/**
 * A taxpayer identification number. A business's is a letter for the kind
 * of taxpayer (P, C, G, Q or V), two zeros, seven digits and a check
 * character. A person's is their Ghana Card number.
 */
export const zTin = z.union(
  [
    zGhanaCard,
    z
      .string()
      .transform((text) => text.replace(/\s/g, "").toUpperCase())
      .pipe(
        z
          .string()
          .regex(/^[PCGQV]00\d{7}[\dX]$/, "Not a TIN")
          .refine(tinChecks, "Not a TIN"),
      ),
  ],
  "Not a TIN",
);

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
    point: GeoPoint | null;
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
  /** Absent from what a phone remembered before businesses had their own look. */
  brand?: BrandingView;
  businessId: string;
  /** Whether the person has set the PIN that switches staff on a phone. */
  hasPin: boolean;
  /** Their membership's id: what a sale names as its seller. */
  membershipId: string;
  /** What colleagues call this person here; null shows their number. */
  myName: null | string;
  /** Their email, and their photo here. Absent from what an older phone kept. */
  myEmail?: null | string;
  myPhotoUrl?: null | string;
  name: string;
  /** What they may do here: their role's, unless the owner chose otherwise. */
  permissions: Permission[];
  role: MemberRole;
  /** Whether it may trade now, and if not, why. */
  standing: BusinessStanding;
  status: BusinessStatus;
  /** When an unverified business must have sent its verification details. */
  verificationDueAt: string;
}
