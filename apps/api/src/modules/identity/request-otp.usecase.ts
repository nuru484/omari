import type { OtpPurpose, OtpSent } from "@omari/core";

import { hashToken } from "../../platform/auth";
import { appDb } from "../../platform/db";
import { checkOtp, codeMessage, issueOtp, otpError } from "./otp";

const HAS_ACCOUNT =
  "You already have an Omari account with this number. Open Omari and sign in, or reset your password.";

/**
 * Sends the code that starts a sign-up or a password reset. The answer is
 * the same whether or not the number has an account: a sign-up for a number
 * that has one is texted a pointer to sign in, and a reset for a number that
 * has none is texted nothing.
 */
export async function requestOtp(input: {
  installationId?: string | undefined;
  phone: string;
  purpose: OtpPurpose;
}): Promise<OtpSent> {
  const exists =
    (await appDb.person.count({
      where: { deletedAt: null, phone: input.phone },
    })) > 0;
  return issueOtp({
    clientHash: input.installationId && hashToken(input.installationId),
    phone: input.phone,
    purpose: input.purpose,
    sms:
      input.purpose === "SIGN_UP"
        ? (code) => (exists ? HAS_ACCOUNT : codeMessage(code))
        : (code) => (exists ? codeMessage(code) : null),
  });
}

/**
 * Says whether a code is right without using it, so the code screen can
 * answer before the person chooses a password. A wrong code spends a try.
 */
export async function checkCode(input: {
  code: string;
  phone: string;
  purpose: OtpPurpose;
}): Promise<void> {
  const verdict = await appDb.$transaction((tx) =>
    checkOtp(tx, input.phone, input.purpose, input.code, { use: false }),
  );
  if (verdict !== "OK") throw otpError(verdict);
}
