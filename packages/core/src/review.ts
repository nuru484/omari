import type { VerificationCheckKind } from "./console";
import type { BusinessRegistration, DocumentKind } from "./onboarding";

/**
 * What a reviewer looks at before a business is approved, and the photos
 * each check is made against, in the order they are worked through.
 */
const REVIEW_CHECKS: readonly {
  documents: readonly DocumentKind[];
  kind: VerificationCheckKind;
}[] = [
  {
    documents: ["GHANA_CARD_FRONT", "GHANA_CARD_BACK"],
    kind: "GHANA_CARD_READABLE",
  },
  { documents: ["SELFIE", "GHANA_CARD_FRONT"], kind: "SELFIE_MATCHES_CARD" },
  { documents: ["GHANA_CARD_FRONT"], kind: "NAME_MATCHES_WALLET" },
  { documents: ["CERTIFICATE"], kind: "BUSINESS_DOCUMENT_VALID" },
  { documents: ["TRADING_PLACE"], kind: "TRADING_PLACE_PLAUSIBLE" },
];

export interface ReviewCheck {
  documents: readonly DocumentKind[];
  kind: VerificationCheckKind;
  /** WAITING too when a photo it was made against has been replaced since. */
  standing: "FAILED" | "PASSED" | "WAITING";
}

/**
 * The checks this application needs, and where each stands: the last word
 * on it counts. A business that is not registered and sent no certificate
 * has no business document to check. Approval waits for all to pass.
 */
export function reviewChecks(application: {
  checks: readonly { at: string; kind: string; passed: boolean }[];
  documents: readonly {
    current: boolean;
    kind: DocumentKind;
    uploadedAt: string;
  }[];
  registration: BusinessRegistration;
}): ReviewCheck[] {
  const onFile = application.documents.filter(({ current }) => current);
  return REVIEW_CHECKS.filter(
    ({ kind }) =>
      kind !== "BUSINESS_DOCUMENT_VALID" ||
      application.registration === "REGISTERED" ||
      onFile.some((document) => document.kind === "CERTIFICATE"),
  ).map(({ documents, kind }) => {
    const last = application.checks
      .filter((check) => check.kind === kind)
      .reduce<{ at: string; passed: boolean } | null>(
        (latest, check) => (latest && latest.at > check.at ? latest : check),
        null,
      );
    const replaced =
      last !== null &&
      onFile.some(
        (document) =>
          documents.includes(document.kind) && document.uploadedAt > last.at,
      );
    return {
      documents,
      kind,
      standing:
        last === null || replaced
          ? "WAITING"
          : last.passed
            ? "PASSED"
            : "FAILED",
    };
  });
}
