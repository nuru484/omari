import {
  type BusinessCategory,
  type BusinessRegistration,
  businessStanding,
  type DocumentKind,
  type GeoPoint,
  type LegalDocumentView,
  type LegalKind,
  type MembershipView,
  type OnboardingStep,
  type OnboardingView,
  type PayerNetwork,
} from "@omari/core";

import { ApiError } from "./api";
import type { Session } from "./session";

export interface BusinessDetails {
  category: BusinessCategory;
  name: string;
  registration: BusinessRegistration;
}

/** All that starting a business asks (design 7.2). */
export interface ShopStart {
  category: BusinessCategory;
  name: string;
  /** The network of the number the owner signed up with: payouts go there. */
  network: PayerNetwork;
  termsVersion: string;
}

/** The server's side of an application, as the signed-in owner. */
export function createOnboarding(session: Pick<Session, "request">) {
  const at = (businessId: string, rest = "") =>
    `/businesses/${businessId}/onboarding${rest}`;
  const view = (answer: unknown) => answer as OnboardingView;
  return {
    /**
     * The terms or the privacy notice in force, or null when none has been
     * published yet. Sending an application names the version of the terms
     * that was shown (design 11.4).
     */
    async legal(kind: LegalKind): Promise<LegalDocumentView | null> {
      try {
        return (await session.request(
          "GET",
          `/legal/${kind.toLowerCase()}`,
        )) as LegalDocumentView;
      } catch (error) {
        if (error instanceof ApiError && error.code === "NOT_FOUND")
          return null;
        throw error;
      }
    },
    async memberships(): Promise<MembershipView[]> {
      const { businesses } = (await session.request(
        "GET",
        "/me/businesses",
      )) as { businesses: MembershipView[] };
      return businesses;
    },
    saveBranch: async (
      businessId: string,
      branch: {
        digitalAddress: null | string;
        location: string;
        name: string;
        point: GeoPoint | null;
      },
    ) => view(await session.request("PUT", at(businessId, "/branch"), branch)),
    saveDetails: async (businessId: string, details: BusinessDetails) =>
      view(await session.request("PUT", at(businessId, "/details"), details)),
    saveGhanaCard: async (businessId: string, number: string) =>
      view(
        await session.request("PUT", at(businessId, "/ghana-card"), { number }),
      ),
    saveTin: async (businessId: string, tin: string) =>
      view(await session.request("PUT", at(businessId, "/tin"), { tin })),
    async start(details: ShopStart): Promise<string> {
      const { businessId } = (await session.request(
        "POST",
        "/businesses",
        details,
      )) as { businessId: string };
      return businessId;
    },
    submit: async (businessId: string, termsVersion: string) =>
      view(
        await session.request("POST", at(businessId, "/submit"), {
          termsVersion,
        }),
      ),
    upload: async (businessId: string, kind: DocumentKind, file: Blob) =>
      view(
        await session.request(
          "PUT",
          at(businessId, `/documents/${kind}`),
          file,
        ),
      ),
    view: async (businessId: string) =>
      view(await session.request("GET", at(businessId))),
  };
}

export type Onboarding = ReturnType<typeof createOnboarding>;

/** Where the app opens for a signed-in person. */
export type Place =
  /** The counter: the person's business may trade, or Omari has paused it. */
  | "HOME"
  /**
   * Starting a business, or one that cannot sell until its verification
   * details are sent or that Omari turned away.
   */
  | "APPLY";

/**
 * The business the app works for and where it opens (design 7.2). A
 * business trades from the day it starts, so the counter opens at once;
 * the phone's own clock closes it on the day the verification details fall
 * due, internet or none. `businessId` is null when the person has no
 * business and starts one.
 */
export function placeFor(
  memberships: readonly MembershipView[],
  now: Date = new Date(),
): {
  businessId: null | string;
  place: Place;
} {
  const open = memberships.find((m) =>
    ["OPEN", "SUSPENDED"].includes(
      businessStanding(m.status, m.verificationDueAt, now),
    ),
  );
  if (open) return { businessId: open.businessId, place: "HOME" };
  // Newest first, as the server lists them. A closed business is over.
  const current = memberships.find((m) => m.status !== "CLOSED");
  return { businessId: current?.businessId ?? null, place: "APPLY" };
}

const DAY_MS = 86_400_000;

/**
 * What an owner is told at the counter while the business is not verified
 * yet; null when there is nothing to do.
 */
export function verifyNotice(
  membership: Pick<MembershipView, "role" | "status" | "verificationDueAt">,
  now: Date = new Date(),
): null | string {
  if (membership.role !== "OWNER") return null;
  if (membership.status === "NEEDS_INFO")
    return "Omari needs a little more from you to verify your business.";
  if (membership.status !== "DRAFT") return null;
  const days = Math.ceil(
    (new Date(membership.verificationDueAt).getTime() - now.getTime()) / DAY_MS,
  );
  return `Send your verification details ${days <= 1 ? "today" : `within ${String(days)} days`} to keep selling.`;
}

const STEP_TITLES: Record<OnboardingStep, string> = {
  BRANCH: "Your first branch",
  DETAILS: "Business details",
  DOCUMENTS: "Business documents",
  GHANA_CARD: "Ghana Card",
  SELFIE: "Selfie",
};

export const stepTitle = (step: OnboardingStep): string => STEP_TITLES[step];

const CATEGORY_WORDS: Record<BusinessCategory, string> = {
  FOOD: "Food",
  MARKET: "Market trader",
  OTHER: "Other",
  PHARMACY: "Pharmacy or chemical shop",
  RETAIL: "Shop",
};
export const categoryWord = (category: BusinessCategory): string =>
  CATEGORY_WORDS[category];

const NETWORK_WORDS: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};
export const networkWord = (network: PayerNetwork): string =>
  NETWORK_WORDS[network];

/** What a step holds now, in one line for the application's list; null when nothing yet. */
export function stepSummary(
  step: OnboardingStep,
  view: OnboardingView,
): null | string {
  const has = (kind: DocumentKind) => view.documents.includes(kind);
  const photos = (kinds: DocumentKind[]) => {
    const count = kinds.filter(has).length;
    return count === 0
      ? null
      : `${String(count)} of ${String(kinds.length)} photos added`;
  };
  switch (step) {
    case "BRANCH":
      return view.branch
        ? [view.branch.name, view.branch.location].filter(Boolean).join(", ")
        : null;
    case "DETAILS":
      return [
        view.business.name,
        categoryWord(view.business.category),
        view.business.registration === "REGISTERED"
          ? "Registered"
          : "Not registered",
      ].join(", ");
    case "DOCUMENTS":
      return view.business.registration === "REGISTERED"
        ? [
            view.business.tin && `TIN ${view.business.tin}`,
            has("CERTIFICATE") && "certificate added",
          ]
            .filter(Boolean)
            .join(", ") || null
        : has("TRADING_PLACE")
          ? "Photo added"
          : null;
    case "GHANA_CARD":
      return (
        [view.ghanaCard, photos(["GHANA_CARD_FRONT", "GHANA_CARD_BACK"])]
          .filter(Boolean)
          .join(", ") || null
      );
    case "SELFIE":
      return has("SELFIE") ? "Photo added" : null;
  }
}
