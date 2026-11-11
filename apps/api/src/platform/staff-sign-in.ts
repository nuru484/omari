import { AppError, type ConsoleSignInStep } from "@omari/core";
import { randomBytes } from "node:crypto";

import type { Prisma } from "../../generated/prisma/client";

import { hashToken } from "./auth";
import { openField, sealField } from "./field-crypto";
import { verifyAgainstNothing, verifyPassword } from "./password";
import { newTotpSecret, totpUri, verifyTotp } from "./totp";

/*
 * Signing in with an email, a password and an authenticator, always
 * (design 6.2): how operators enter the console and a bank's people enter
 * theirs. The two realms keep separate tables, cookies and sessions; what
 * they share is this check, so a fault in it is put right once.
 */

const MINUTE = 60_000;
/** Wrong passwords or codes in a row before sign-in pauses. */
export const SIGN_IN_TRIES = 5;
export const LOCK_MS = 15 * MINUTE;
const RECOVERY_CODES = 8;

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
/** Ten characters with nothing that reads as something else, shown as two fives. */
function recoveryCode(): string {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length] ?? "a").join(
    "",
  );
}

/** What signing in reads of an account, whichever realm keeps it. */
export interface StaffAccount {
  email: string;
  id: string;
  passwordHash: null | string;
  recoveryHashes: string[];
  status: string;
  totpConfirmedAt: Date | null;
  totpSecretEnc: null | string;
}

/**
 * A realm's accounts. Both realms' tables carry the same sign-in columns
 * under the same names, so a change is written once, in the operator
 * table's terms, and each realm applies it to its own table.
 */
export interface StaffStore {
  /** Applies a change to the accounts it fits, and says how many that was. */
  change: (
    data: Prisma.OperatorUpdateManyMutationInput,
    where: Prisma.OperatorWhereInput,
  ) => Promise<number>;
  /** The account with this email, or null when nobody here may sign in with it. */
  find: (email: string) => Promise<null | StaffAccount>;
}

/** Signed in: the account, and at a first sign-in the recovery codes, shown once. */
export interface StaffVerified {
  account: StaffAccount;
  recoveryCodes?: string[];
}

/**
 * Checks an email, a password and a code. Without a code the answer says
 * what is needed: the code, or at the first sign-in the secret to add to an
 * authenticator. The first right code confirms the authenticator and makes
 * the recovery codes. A code works once; a recovery code is spent when
 * used. Five wrong passwords or codes in a row pause the account for
 * fifteen minutes, and an unknown email fails exactly as a wrong password
 * does. The caller opens the session and clears the count of wrong tries.
 */
export async function verifyStaff(
  store: StaffStore,
  input: { code?: string | undefined; email: string; password: string },
  issuer: string,
): Promise<ConsoleSignInStep | StaffVerified> {
  const account = await store.find(input.email);
  const open = (id: string): Prisma.OperatorWhereInput => ({
    id,
    OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
  });
  /** Pauses an account whose tries are all spent, and gives them back for after. */
  const pause = (id: string) =>
    store.change(
      { failedSignIns: 0, lockedUntil: new Date(Date.now() + LOCK_MS) },
      { ...open(id), failedSignIns: { gte: SIGN_IN_TRIES } },
    );

  // A try is spent before anything is compared, one at a time, so tries
  // that arrive together cannot all be let through.
  if (account) {
    const spent = await store.change(
      { failedSignIns: { increment: 1 } },
      { ...open(account.id), failedSignIns: { lt: SIGN_IN_TRIES } },
    );
    if (spent === 0) {
      // Tries left spent by requests that never finished still pause.
      await pause(account.id);
      throw new AppError("RATE_LIMITED", "account is locked");
    }
  }

  /** Leaves the try spent, and pauses the account once the fifth is. */
  const failed = async (code: "INVALID_CREDENTIALS" | "OTP_INVALID") => {
    if (account) await pause(account.id);
    return new AppError(code);
  };

  const usable = account?.status === "ACTIVE" && account.passwordHash;
  const right = usable
    ? await verifyPassword(input.password, usable)
    : await verifyAgainstNothing(input.password);
  if (!account || !right) throw await failed("INVALID_CREDENTIALS");

  const enrolled = account.totpConfirmedAt !== null;
  let secret = account.totpSecretEnc
    ? openField(account.totpSecretEnc, account.id)
    : null;
  if (input.code === undefined) {
    // The password was right and no code was tried: the try comes back.
    await store.change(
      { failedSignIns: { decrement: 1 } },
      { failedSignIns: { gt: 0 }, id: account.id },
    );
    if (enrolled) return { step: "TOTP" };
    if (!secret) {
      secret = newTotpSecret();
      await store.change(
        { totpSecretEnc: sealField(secret, account.id) },
        { id: account.id },
      );
    }
    return {
      secret,
      step: "ENROL",
      uri: totpUri(secret, account.email, issuer),
    };
  }
  if (!secret) throw await failed("OTP_INVALID");

  let recoveryCodes: string[] | undefined;
  if (/^\d{6}$/.test(input.code)) {
    const step = verifyTotp(secret, input.code);
    if (step === null) throw await failed("OTP_INVALID");
    if (!enrolled)
      recoveryCodes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
    // A code works once: the step must be later than any accepted before,
    // whatever else is signing in beside this.
    const used = await store.change(
      {
        totpLastStep: BigInt(step),
        ...(recoveryCodes
          ? {
              recoveryHashes: recoveryCodes.map(hashToken),
              totpConfirmedAt: new Date(),
            }
          : {}),
      },
      {
        id: account.id,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: BigInt(step) } }],
      },
    );
    if (used === 0) throw await failed("OTP_INVALID");
  } else {
    // A recovery code, for someone without their authenticator.
    const hash = hashToken(input.code);
    if (!enrolled || !account.recoveryHashes.includes(hash))
      throw await failed("OTP_INVALID");
    const spent = await store.change(
      {
        recoveryHashes: account.recoveryHashes.filter((kept) => kept !== hash),
      },
      { id: account.id, recoveryHashes: { has: hash } },
    );
    if (spent === 0) throw await failed("OTP_INVALID");
  }

  return {
    account,
    ...(recoveryCodes
      ? {
          recoveryCodes: recoveryCodes.map(
            (code) => `${code.slice(0, 5)}-${code.slice(5)}`,
          ),
        }
      : {}),
  };
}
