import { zPassword, zPhone } from "@omari/core";

export { localPhone, secondsUntil } from "@omari/core";

import { ApiError } from "./api";

/** Why a typed phone number cannot be used, or undefined when it can. */
export const phoneError = (text: string): string | undefined =>
  zPhone.safeParse(text).success
    ? undefined
    : "Enter a Ghana phone number, like 024 123 4567.";

/** Why a new password cannot be used, in the catalogue's own words. */
export function passwordError(text: string): string | undefined {
  const parsed = zPassword.safeParse(text);
  return parsed.success
    ? undefined
    : `${parsed.error.issues[0]?.message ?? "Choose another password"}.`;
}

/** The sentence to show for a failed call on a sign-in screen. */
export function failureText(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong. Try again.";
  // The client's offline sentence speaks of sales; here nothing works offline.
  return error.code === "OFFLINE"
    ? "No internet. Connect and try again."
    : error.message;
}

export const failureCode = (error: unknown): string | undefined =>
  error instanceof ApiError ? error.code : undefined;
