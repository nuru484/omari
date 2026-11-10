const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ponytail: fixed here until the platform settings screen (build plan 1.4)
// makes them data.
export const OTP_TTL_MS = 5 * MINUTE;
export const OTP_RESEND_MS = MINUTE;
/** How long a code checked on its own screen stays good for the step after it. */
export const OTP_CHECKED_TTL_MS = 10 * MINUTE;
export const OTP_MAX_TRIES = 5;
export const OTP_WINDOW_MS = 60 * MINUTE;
/** Codes sent in one window, per number, per phone or browser, per address. */
export const OTP_SEND_LIMITS = { client: 10, ip: 30, phone: 5 } as const;

export const LOGIN_WINDOW_MS = 15 * MINUTE;
/** Wrong passwords in one window before sign-in pauses. */
export const LOGIN_FAILURE_LIMITS = { ip: 30, phone: 5 } as const;

export const ACCESS_TTL_SECONDS = 15 * 60;
/** Slides forward at each refresh: a phone unused this long signs in again. */
export const DEVICE_SESSION_TTL_MS = 90 * DAY;
export const WEB_SESSION_TTL_MS = 7 * DAY;
export const BROWSER_COOKIE_TTL_MS = 365 * DAY;
export const STEP_UP_TTL_MS = 5 * MINUTE;
/**
 * How long the token just replaced still works. A phone on a poor network
 * can lose the answer to a refresh and must be able to ask again; past this
 * an old token means it was copied.
 */
export const REFRESH_GRACE_MS = MINUTE;

export interface Challenge {
  attempts: number;
  consumedAt: Date | null;
  expiresAt: Date;
}

/** Whether a code may still be tried. A used, expired or exhausted code is dead. */
export const challengeIsLive = (
  challenge: Challenge | null,
  now: Date,
): challenge is Challenge =>
  challenge !== null &&
  challenge.consumedAt === null &&
  challenge.expiresAt > now &&
  challenge.attempts < OTP_MAX_TRIES;

export interface Counts {
  client: number;
  ip: number;
  phone: number;
}

export const overLimit = (
  counts: Counts,
  limits: Partial<Record<keyof Counts, number>>,
): boolean =>
  (Object.keys(limits) as (keyof Counts)[]).some(
    (key) => counts[key] >= (limits[key] ?? Infinity),
  );

export interface RefreshState {
  expiresAt: Date;
  previousHash: null | string;
  refreshHash: string;
  revokedAt: Date | null;
  rotatedAt: Date | null;
}

export type RefreshVerdict = "DEAD" | "GRACE" | "REUSED" | "ROTATE";

/**
 * What a presented refresh token means for its session. ROTATE: it is the
 * current one. GRACE: it is the one just replaced, inside the grace period.
 * REUSED: it is older than that, so someone holds a copy and the session
 * must be revoked. DEAD: the session is already over.
 */
export function judgeRefresh(
  session: RefreshState,
  presentedHash: string,
  now: Date,
): RefreshVerdict {
  if (session.revokedAt !== null || session.expiresAt <= now) return "DEAD";
  if (presentedHash === session.refreshHash) return "ROTATE";
  if (
    presentedHash === session.previousHash &&
    session.rotatedAt !== null &&
    now.getTime() - session.rotatedAt.getTime() <= REFRESH_GRACE_MS
  )
    return "GRACE";
  return "REUSED";
}

export const isSteppedUp = (steppedUpAt: Date | null, now: Date): boolean =>
  steppedUpAt !== null &&
  now.getTime() - steppedUpAt.getTime() <= STEP_UP_TTL_MS;
