import type {
  BusinessCategory,
  BusinessRegistration,
  BusinessStatus,
  DocumentKind,
  GeoPoint,
  LegalDocumentView,
  LegalKind,
  MembershipView,
  OnboardingStep,
  OnboardingView,
  OtpSent,
  PayerNetwork,
} from "@omari/core";

import { ApiError } from "./api";
import type { Session } from "./session";

export interface BusinessDetails {
  category: BusinessCategory;
  name: string;
  registration: BusinessRegistration;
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
    /** Names the payout wallet; a code is texted to its number. */
    setWallet: async (
      businessId: string,
      wallet: { msisdn: string; network: PayerNetwork },
    ) =>
      (await session.request(
        "PUT",
        at(businessId, "/wallet"),
        wallet,
      )) as OtpSent,
    async start(details: BusinessDetails): Promise<string> {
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
    verifyWallet: async (businessId: string, code: string) =>
      view(
        await session.request("POST", at(businessId, "/wallet/verify"), {
          code,
        }),
      ),
    view: async (businessId: string) =>
      view(await session.request("GET", at(businessId))),
  };
}

export type Onboarding = ReturnType<typeof createOnboarding>;

/** Where the app opens for a signed-in person. */
export type Place =
  /** The counter: the person's business is approved. */
  | "HOME"
  /** Filling in, correcting, or waiting on an application. */
  | "APPLY";

const OPEN: readonly BusinessStatus[] = ["APPROVED", "SUSPENDED"];

/**
 * The business the app works for and where it opens (design 7.2): the
 * counter once any business of the person's is approved, the application
 * otherwise. `businessId` is null when the person has no business to
 * continue and starts a new application.
 */
export function placeFor(memberships: readonly MembershipView[]): {
  businessId: null | string;
  place: Place;
} {
  const open = memberships.find((m) => OPEN.includes(m.status));
  if (open) return { businessId: open.businessId, place: "HOME" };
  // Newest first, as the server lists them. A closed business is over.
  const current = memberships.find((m) => m.status !== "CLOSED");
  return { businessId: current?.businessId ?? null, place: "APPLY" };
}

const STEP_TITLES: Record<OnboardingStep, string> = {
  BRANCH: "Your first branch",
  DETAILS: "Business details",
  DOCUMENTS: "Business documents",
  GHANA_CARD: "Ghana Card",
  SELFIE: "Selfie",
  WALLET: "Payout wallet",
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
  localPhone: (e164: string) => string,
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
    case "WALLET":
      return view.wallet
        ? `${networkWord(view.wallet.network)} ${localPhone(view.wallet.msisdn)}${view.wallet.verified ? "" : ", not confirmed yet"}`
        : null;
  }
}
