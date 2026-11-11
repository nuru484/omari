import { z } from "zod";

import { zOtpCode } from "./identity";
import { ONBOARDING_STEPS } from "./onboarding";
import { zId } from "./schemas";

/**
 * What an operator's role may be given (design Appendix A, with the three
 * the console itself needs). Roles are data: each names the permissions it
 * holds, because the client's team will change shape (design 2.2).
 */
export const OPERATOR_PERMISSIONS = [
  /** Read the audit trail across businesses. */
  "audit.read",
  /** Add a bank and its people, and stop working with one (design 7.28). */
  "bank.manage",
  /** Publish a version of the terms or the privacy notice. */
  "legal.publish",
  /** Open a business's record; the sensitive parts ask for a reason. */
  "merchant.read",
  "merchant.suspend",
  "operator.manage",
  /** See reconciliation runs and what they found, and start one. */
  "payment.reconcile",
  "payment.resolve",
  "plan.manage",
  "refund.initiate",
  /** Approve or refuse a business's own SMS sender name. */
  "sender.review",
  "settings.manage",
  /** Work the verification queue, and confirm a change of owner. */
  "verification.review",
  "wallet.review",
] as const;
export type OperatorPermission = (typeof OPERATOR_PERMISSIONS)[number];

const zEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** Longer than a merchant's: an operator's password guards every business. */
export const zOperatorPassword = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128, "Use at most 128 characters");

/** Ten characters from a recovery code, however it was typed. */
const zRecoveryCode = z
  .string()
  .transform((text) => text.replace(/[\s-]/g, "").toLowerCase())
  .pipe(z.string().regex(/^[0-9a-z]{10}$/));

export const zConsoleSignIn = z.strictObject({
  /** The authenticator's six digits, or one recovery code. */
  code: z.union([zOtpCode, zRecoveryCode]).optional(),
  email: zEmail,
  password: z.string().min(1).max(128),
});

export const zOperatorSetup = z.strictObject({
  password: zOperatorPassword,
  token: z.string().min(20).max(64),
});

export const zOperatorCreate = z.strictObject({
  email: zEmail,
  name: z.string().trim().min(2).max(80),
  roleId: zId,
});

export const zOperatorChange = z.strictObject({
  active: z.boolean(),
  roleId: zId,
});

export const zOperatorRole = z.strictObject({
  name: z.string().trim().min(2).max(60),
  permissions: z.array(z.enum(OPERATOR_PERMISSIONS)).max(20),
});

/** Why an operator is doing something sensitive: kept in the audit trail, shown to the merchant. */
export const zReason = z.string().trim().min(5).max(500);
export const zWithReason = z.strictObject({ reason: zReason });

export const zRequestInformation = z.strictObject({
  message: z.string().trim().min(5).max(500),
  steps: z.array(z.enum(ONBOARDING_STEPS)).min(1).max(6),
});

/** One line of a reviewer's checklist. */
export const zVerificationCheck = z.strictObject({
  detail: z.string().trim().max(200).optional(),
  kind: z.enum([
    "GHANA_CARD_READABLE",
    "SELFIE_MATCHES_CARD",
    "NAME_MATCHES_WALLET",
    "BUSINESS_DOCUMENT_VALID",
    "TRADING_PLACE_PLAUSIBLE",
  ]),
  passed: z.boolean(),
});
export type VerificationCheckKind = z.output<typeof zVerificationCheck>["kind"];

/** What an operator's sign-in answers before there is a session. */
export type ConsoleSignInStep =
  /** The password is right; the authenticator's code is needed. */
  | { step: "TOTP" }
  /** First time: add this secret to an authenticator, then send its code. */
  | { secret: string; step: "ENROL"; uri: string };

export interface OperatorView {
  email: string;
  id: string;
  name: string;
  permissions: OperatorPermission[];
  role: string;
}

/** What the console holds once signed in: the session itself is an httpOnly cookie. */
export interface ConsoleSession {
  csrfToken: string;
  operator: OperatorView;
  /** Shown once, at first enrolment: each signs in once without the authenticator. */
  recoveryCodes?: string[];
}
