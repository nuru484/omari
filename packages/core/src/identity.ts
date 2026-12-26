import { z } from "zod";

import { zPhone } from "./schemas";

/** Six digits, as sent by SMS. */
export const zOtpCode = z.string().regex(/^\d{6}$/, "A code is six digits");

/**
 * Simple rules a person can meet on a small phone: long enough, and not all
 * one kind of character. The upper bound keeps hashing cost bounded.
 */
export const zPassword = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(128, "Use at most 128 characters")
  .refine(
    (text) => /\d/.test(text) && /\D/.test(text),
    "Use letters and at least one number",
  );

/** Made once by the app and kept in the phone's secure store. */
export const zInstallationId = z.uuid();

/** Why a code is sent without a session: step-up codes go to the person signed in. */
export const OTP_PURPOSES = ["SIGN_UP", "PASSWORD_RESET"] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const zOtpRequest = z.strictObject({
  installationId: zInstallationId.optional(),
  phone: zPhone,
  purpose: z.enum(OTP_PURPOSES),
});

/** Asks whether a code is right, before the step that uses it. */
export const zOtpCheck = z.strictObject({
  code: zOtpCode,
  phone: zPhone,
  purpose: z.enum(OTP_PURPOSES),
});

export const zSignUp = z.strictObject({
  code: zOtpCode,
  installationId: zInstallationId,
  password: zPassword,
  phone: zPhone,
});

/** A phone this person has not used before must also send the code it is texted. */
export const zSignIn = z.strictObject({
  code: zOtpCode.optional(),
  installationId: zInstallationId,
  // Not zPassword: a rule added later must not lock out an older password.
  password: z.string().min(1).max(128),
  phone: zPhone,
});

export const zWebSignIn = zSignIn.omit({ installationId: true });

/** Signing up from a browser: the code proves the number, and this browser with it. */
export const zWebSignUp = zSignUp.omit({ installationId: true });

export const zRefresh = z.strictObject({
  refreshToken: z.string().min(20).max(200),
});

export const zPasswordReset = z.strictObject({
  code: zOtpCode,
  password: zPassword,
  phone: zPhone,
});

/** Whether signing in from a new browser needs a texted code as well. */
export const zSignInSecurity = z.strictObject({
  codeOnNewBrowser: z.boolean(),
});
export type SignInSecurity = z.output<typeof zSignInSecurity>;

/** A new password for someone signed in, who has just confirmed a code. */
export const zPasswordChange = zPasswordReset.pick({ password: true });

/** One browser a person or an operator is signed in on. */
export interface SignedInBrowser {
  current: boolean;
  id: string;
  signedInAt: string;
}

export const zStepUpVerify = z.strictObject({ code: zOtpCode });

/** When the code sent stops working, and when another may be asked for. */
export interface OtpSent {
  expiresAt: string;
  resendAt: string;
}

export interface PersonView {
  id: string;
  phone: string;
}

/** What the app holds after signing in. The refresh token is used once. */
export interface AppSession {
  accessToken: string;
  /** When the access token stops working. */
  expiresAt: string;
  person: PersonView;
  refreshToken: string;
}

/** The answer to a sign-in: a session, or a code was sent and must come back. */
export type SignInResult<Session> =
  ({ step: "CODE" } & OtpSent) | ({ step: "DONE" } & Session);

/** What the browser holds: the session itself is an httpOnly cookie. */
export interface WebSession {
  /** Sent back as X-CSRF-Token on every request that changes something. */
  csrfToken: string;
  person: PersonView;
}

/** "+233241234567" as people say it: "024 123 4567". */
export const localPhone = (e164: string): string =>
  e164.replace(/^\+233(\d{2})(\d{3})(\d{4})$/, "0$1 $2 $3");

/** Whole seconds until a time, never below zero: the resend timer. */
export const secondsUntil = (iso: string, now: number): number =>
  Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000));
