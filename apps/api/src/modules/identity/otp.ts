import { AppError, newId, type OtpSent } from "@omari/core";
import { randomInt } from "node:crypto";

import type { OtpPurpose } from "../../../generated/prisma/client";

import { hashToken, sameHash } from "../../platform/auth";
import { appDb, type Tx } from "../../platform/db";
import { currentContext } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { sendSms } from "../../platform/sms";
import {
  challengeIsLive,
  OTP_CHECKED_TTL_MS,
  OTP_MAX_TRIES,
  OTP_RESEND_MS,
  OTP_TTL_MS,
  OTP_WINDOW_MS,
  overLimit,
} from "./domain/policy";

// Salted with the challenge id, so equal codes never share a hash.
const codeHash = (challengeId: string, code: string) =>
  hashToken(`${challengeId}:${code}`);

export const codeMessage = (code: string): string =>
  `Omari code: ${code}. It works for 5 minutes. Do not share it with anyone.`;

export interface OtpIssue {
  /** Hash of the installation id or browser token asking, when there is one. */
  clientHash?: string | undefined;
  phone: string;
  purpose: OtpPurpose;
  /**
   * The text to send for the code, or null to send nothing. Either way the
   * caller's answer is the same, so it never shows whether a number has an account.
   */
  sms?: (code: string) => null | string;
}

/**
 * Makes a code and texts it, inside the limits per number, per phone or
 * browser and per address. A new code replaces the last one for the same purpose.
 */
export async function issueOtp(issue: OtpIssue): Promise<OtpSent> {
  const { clientHash, phone, purpose, sms = codeMessage } = issue;
  const ip = currentContext()?.ip;
  const now = new Date();
  const since = { gte: new Date(now.getTime() - OTP_WINDOW_MS) };
  const id = newId();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  const limits = {
    client: await setting("otp.sends_per_hour.client"),
    ip: await setting("otp.sends_per_hour.address"),
    phone: await setting("otp.sends_per_hour.number"),
  };

  const allowed = await appDb.$transaction(async (tx) => {
    // Two requests for one number count each other.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${phone}, 0))`;
    const latest = await tx.otpChallenge.findFirst({
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
      where: { phone, purpose },
    });
    if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RESEND_MS)
      return false;
    const counts = {
      client: clientHash
        ? await tx.otpChallenge.count({
            where: { clientHash, createdAt: since },
          })
        : 0,
      ip: ip
        ? await tx.otpChallenge.count({ where: { createdAt: since, ip } })
        : 0,
      phone: await tx.otpChallenge.count({
        where: { createdAt: since, phone },
      }),
    };
    if (overLimit(counts, limits)) return false;
    await tx.otpChallenge.create({
      data: {
        clientHash: clientHash ?? null,
        codeHash: codeHash(id, code),
        createdAt: now,
        expiresAt,
        id,
        ip: ip ?? null,
        phone,
        purpose,
      },
    });
    return true;
  });
  if (!allowed) throw new AppError("RATE_LIMITED", "otp send limit reached");

  const text = sms(code);
  if (text !== null) await sendSms({ text, to: phone });
  return {
    expiresAt: expiresAt.toISOString(),
    resendAt: new Date(now.getTime() + OTP_RESEND_MS).toISOString(),
  };
}

export type OtpVerdict = "EXPIRED" | "INVALID" | "OK";

/**
 * Tries a code against the newest challenge for this number and purpose.
 * Every try is spent before the code is compared, and a right code is used
 * exactly once, whatever runs beside it. The caller must commit a verdict
 * that is not OK before raising its error, or the spent try is rolled back.
 *
 * With `use: false` a right code is left unused and given ten more minutes:
 * the code screen checks it, and the step after presents it again.
 */
export async function checkOtp(
  tx: Tx,
  phone: string,
  purpose: OtpPurpose,
  code: string,
  { use = true }: { use?: boolean } = {},
): Promise<OtpVerdict> {
  const now = new Date();
  const challenge = await tx.otpChallenge.findFirst({
    orderBy: { createdAt: "desc" },
    where: { phone, purpose },
  });
  if (!challenge) return "INVALID";
  if (!challengeIsLive(challenge, now)) return "EXPIRED";
  const spent = await tx.otpChallenge.updateMany({
    data: { attempts: { increment: 1 } },
    where: {
      attempts: { lt: OTP_MAX_TRIES },
      consumedAt: null,
      id: challenge.id,
    },
  });
  if (spent.count === 0) return "EXPIRED";
  if (!sameHash(codeHash(challenge.id, code), challenge.codeHash))
    return "INVALID";
  const used = await tx.otpChallenge.updateMany({
    data: use
      ? { consumedAt: now }
      : { expiresAt: new Date(now.getTime() + OTP_CHECKED_TTL_MS) },
    where: { consumedAt: null, id: challenge.id },
  });
  return used.count === 1 ? "OK" : "EXPIRED";
}

export const otpError = (verdict: Exclude<OtpVerdict, "OK">): AppError =>
  new AppError(verdict === "EXPIRED" ? "OTP_EXPIRED" : "OTP_INVALID");
