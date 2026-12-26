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

/** Turning an operator's own authenticator on: their password again. */
export const zAuthenticatorStart = zConsoleSignIn.pick({ password: true });

/** An operator's own name, as the rest of the console sees it. */
export const zOperatorProfile = zOperatorCreate.pick({ name: true });

/** A new password: the old one again, and a code when they have an authenticator. */
export const zOperatorPasswordChange = zConsoleSignIn
  .pick({ code: true, password: true })
  .extend({ newPassword: zOperatorPassword });

/** A new address to sign in with: the password, and a code where there is an authenticator. */
export const zOperatorEmailChange = zConsoleSignIn
  .pick({ code: true, password: true })
  .extend({ newEmail: zEmail });

/** The first code from the authenticator being added. */
export const zAuthenticatorConfirm = z.strictObject({ code: zOtpCode });

/** Turning it off: the password, and a code or a recovery code. */
export const zAuthenticatorRemove = zConsoleSignIn
  .pick({ code: true, password: true })
  .required();

/** What an authenticator app needs to add the account, shown once. */
export interface AuthenticatorSecret {
  secret: string;
  uri: string;
}

/**
 * What an operator's sign-in answers before there is a session: the
 * password is right, and they have an authenticator whose code is needed.
 */
export interface ConsoleSignInStep {
  step: "TOTP";
}

export interface OperatorView {
  email: string;
  id: string;
  name: string;
  permissions: OperatorPermission[];
  /** Under the API's own address; null while they have none. */
  photoUrl: null | string;
  role: string;
  /** They chose to be asked for an authenticator's code when signing in. */
  twoFactor: boolean;
}

/** What the console holds once signed in: the session itself is an httpOnly cookie. */
export interface ConsoleSession {
  csrfToken: string;
  operator: OperatorView;
}

/** What waits on Omari, by queue; a queue the operator may not open is absent. */
export type ConsoleWaiting = Partial<
  Record<
    "exceptions" | "sender-ids" | "support" | "verification" | "wallets",
    number
  >
>;
