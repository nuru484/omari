import {
  AppError,
  type AppSession,
  newId,
  newToken,
  type OtpSent,
  type PersonView,
  type SignInResult,
  type WebSession,
} from "@omari/core";

import type { RevokedReason } from "./sessions";

import { writeAudit } from "../../platform/audit";
import { csrfTokenFor, hashToken } from "../../platform/auth";
import { appDb, type Tx } from "../../platform/db";
import { currentContext } from "../../platform/logging";
import { LOGIN_WINDOW_MS, overLimit } from "./domain/policy";
import { verifyAgainstNothing, verifyPassword } from "../../platform/password";
import { setting } from "../../platform/settings";
import { signInSecurity } from "./security.usecase";
import { checkOtp, issueOtp, otpError } from "./otp";
import { appSession, openDeviceSession, openWebSession } from "./sessions";

/** How a session ended that means its phone or browser is trusted no longer. */
const PROVES_AGAIN = new Set<string>([
  "LOCKED",
  "REFRESH_REUSED",
] satisfies RevokedReason[]);

interface Credentials {
  code?: string | undefined;
  password: string;
  phone: string;
}

/**
 * Checks a password, inside the limits on wrong ones per number and per
 * address. An unknown number and a wrong password fail the same way and
 * take the same time. A try is recorded as wrong before the password is
 * looked at, one number at a time, so tries that arrive together cannot
 * all be let through; a right one then takes its record back.
 */
async function checkPassword({
  password,
  phone,
}: Credentials): Promise<PersonView> {
  const ip = currentContext()?.ip;
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MS);
  const limits = {
    ip: await setting("sign_in.wrong_passwords.address"),
    phone: await setting("sign_in.wrong_passwords.number"),
  };
  const tryId = newId();
  const allowed = await appDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${phone}, 1))`;
    // A success, or a password reset, clears the wrong tries before it.
    const lastGood = await tx.loginAttempt.findFirst({
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
      where: { createdAt: { gte: windowStart }, phone, succeeded: true },
    });
    const failures = {
      client: 0,
      ip: ip
        ? await tx.loginAttempt.count({
            where: { createdAt: { gte: windowStart }, ip, succeeded: false },
          })
        : 0,
      phone: await tx.loginAttempt.count({
        where: {
          createdAt: { gt: lastGood?.createdAt ?? windowStart },
          phone,
          succeeded: false,
        },
      }),
    };
    if (overLimit(failures, limits)) return false;
    await tx.loginAttempt.create({
      data: { id: tryId, ip: ip ?? null, phone, succeeded: false },
    });
    return true;
  });
  if (!allowed) throw new AppError("RATE_LIMITED", "too many wrong passwords");

  const person = await appDb.person.findFirst({
    select: {
      credential: { select: { passwordHash: true } },
      id: true,
      lockedAt: true,
      phone: true,
    },
    where: { deletedAt: null, phone },
  });
  const succeeded = person?.credential
    ? await verifyPassword(password, person.credential.passwordHash)
    : await verifyAgainstNothing(password);
  if (!person || !succeeded) throw new AppError("INVALID_CREDENTIALS");
  // Locked by Omari: said only to whoever knows the password, and the try
  // is neither a wrong one nor a sign-in.
  if (person.lockedAt !== null) {
    await appDb.loginAttempt.delete({ where: { id: tryId } });
    throw new AppError("ACCOUNT_LOCKED", `person ${person.id}`);
  }
  await appDb.$transaction([
    appDb.loginAttempt.delete({ where: { id: tryId } }),
    appDb.loginAttempt.create({
      data: { id: newId(), ip: ip ?? null, phone, succeeded: true },
    }),
  ]);
  return { id: person.id, phone: person.phone };
}

/**
 * Opens a session once the phone or browser is proven: one this person has
 * used before, or one that returns the code texted to their number.
 */
async function proveAndOpen<T>(
  person: PersonView,
  input: Credentials,
  client: { hash: string | undefined; known: boolean; realm: "APP" | "WEB" },
  open: (tx: Tx) => Promise<T>,
): Promise<({ step: "CODE" } & OtpSent) | { step: "DONE"; value: T }> {
  const { code } = input;
  if (!client.known && code === undefined)
    return {
      step: "CODE",
      ...(await issueOtp({
        clientHash: client.hash,
        phone: person.phone,
        purpose: "SIGN_IN",
      })),
    };
  const result = await appDb.$transaction(async (tx) => {
    if (!client.known && code !== undefined) {
      const verdict = await checkOtp(tx, person.phone, "SIGN_IN", code);
      if (verdict !== "OK") return { verdict };
    }
    const value = await open(tx);
    await writeAudit(tx, {
      action: "person.signed_in",
      actor: { id: person.id, type: "PERSON" },
      realm: client.realm,
      resource: { id: person.id, type: "person" },
    });
    return { value, verdict: "OK" as const };
  });
  if (result.verdict !== "OK") throw otpError(result.verdict);
  return { step: "DONE", value: result.value };
}

/** Signs a phone in. A phone new to this person must return a code first. */
export async function signInApp(
  input: { installationId: string } & Credentials,
): Promise<SignInResult<AppSession>> {
  const person = await checkPassword(input);
  const installationHash = hashToken(input.installationId);
  const last = await appDb.deviceSession.findFirst({
    orderBy: { createdAt: "desc" },
    select: { revokedReason: true },
    where: { installationHash, personId: person.id },
  });
  const result = await proveAndOpen(
    person,
    input,
    {
      hash: installationHash,
      // A phone whose token was copied, or whose owner was locked, proves
      // itself again.
      known: last !== null && !PROVES_AGAIN.has(last.revokedReason ?? ""),
      realm: "APP",
    },
    (tx) => openDeviceSession(tx, person.id, installationHash),
  );
  if (result.step === "CODE") return result;
  return {
    step: "DONE",
    ...(await appSession(
      person,
      result.value.sessionId,
      result.value.refreshToken,
    )),
  };
}

/** What a web sign-in sets as cookies, beside what the page is told. */
export interface WebSignedIn extends WebSession {
  browserToken: string;
  sessionToken: string;
}

/** Whether this person's last session, on a phone or a browser, ended in a lock. */
async function endedInLock(personId: string): Promise<boolean> {
  const last = {
    orderBy: { createdAt: "desc" },
    select: { revokedReason: true },
    where: { personId },
  } as const;
  const ended = await Promise.all([
    appDb.deviceSession.findFirst(last),
    appDb.webSession.findFirst(last),
  ]);
  return ended.some((session) =>
    PROVES_AGAIN.has(session?.revokedReason ?? ""),
  );
}

/**
 * Signs a browser in. The browser cookie marks one this person has signed
 * in from before. Any other returns a code first when the person has asked
 * for that, and always after a lock (design 6.2).
 */
export async function signInWeb(
  input: Credentials,
  browserToken: string | undefined,
): Promise<SignInResult<WebSignedIn>> {
  const person = await checkPassword(input);
  const lastHere =
    browserToken === undefined
      ? null
      : await appDb.webSession.findFirst({
          orderBy: { createdAt: "desc" },
          select: { revokedReason: true },
          where: { browserHash: hashToken(browserToken), personId: person.id },
        });
  // A browser used before, unless its last session ended in a lock.
  const usedHere =
    lastHere !== null && !PROVES_AGAIN.has(lastHere.revokedReason ?? "");
  const known =
    usedHere ||
    !(
      (await signInSecurity(person.id)).codeOnNewBrowser ||
      (await endedInLock(person.id))
    );
  const browser = browserToken ?? newToken();
  const result = await proveAndOpen(
    person,
    input,
    { hash: browserToken && hashToken(browserToken), known, realm: "WEB" },
    (tx) => openWebSession(tx, person.id, hashToken(browser)),
  );
  if (result.step === "CODE") return result;
  return {
    browserToken: browser,
    csrfToken: csrfTokenFor(result.value),
    person,
    sessionToken: result.value,
    step: "DONE",
  };
}
