import type { RequestHandler } from "express";

import { AppError } from "@omari/core";
import { Redis } from "ioredis";

import { env } from "./config";
import { logger } from "./logging";
import { setting } from "./settings";

// One command at a time and no waiting on a Redis that is away: a limit
// must never be what keeps a request from being answered.
const redis = new Redis(env.REDIS_URL, {
  enableOfflineQueue: false,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
});
redis.on("error", () => undefined);
let connecting: Promise<unknown> | undefined;
// Connects at the first count, not when the file is read.
const connected = () => (connecting ??= redis.connect().catch(() => undefined));

/** The connection itself, for other marks that must never hold up their caller. */
export const redisNow = async (): Promise<Redis> => {
  await connected();
  return redis;
};

export const closeRateLimits = async (): Promise<void> => {
  await connecting;
  redis.disconnect();
};

/** A place taken in a window; give it back if what it was taken for never happened. */
export interface Claim {
  release: () => Promise<void>;
}

/**
 * Takes one of `limit` places for a key in the current window, or returns
 * null when none is left. The count is one command in Redis, so requests
 * that arrive together cannot all be let through, which a count read from
 * the database and then acted on cannot promise (design 5.3, 11.2).
 *
 * With Redis away every place is given: the limits kept in the database
 * still hold, and a Redis outage must not stop sign-ins or payments
 * (design 4.1).
 */
export async function claim(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<Claim | null> {
  const bucket = `limit:${key}:${String(Math.floor(Date.now() / (windowSeconds * 1000)))}`;
  const release = async () => {
    await redis
      .multi()
      .decr(bucket)
      .expire(bucket, windowSeconds)
      .exec()
      .catch(() => undefined);
  };
  try {
    await connected();
    const answer = await redis
      .multi()
      .incr(bucket)
      .expire(bucket, windowSeconds)
      .exec();
    const count = Number(answer?.[0]?.[1]);
    if (!Number.isFinite(count)) throw new Error("no count came back");
    if (count <= limit) return { release };
    await release();
    return null;
  } catch (error) {
    logger.warn({ err: error }, "rate limit not counted: redis is away");
    return { release: () => Promise.resolve() };
  }
}

// Sign-in and its codes, the console's sign-in, and the pages anyone may
// open to pay or to stop messages. Providers' webhooks and USSD gateways
// are not here: they prove themselves, and speak for many people at once.
const OPEN_TO_ANYONE = /^\/(auth|console\/auth|pay|shop|stop)\//;

/**
 * Bounds what one address may send to the routes that need no session
 * (design 5.3 step 2). Each of those has its own limits by number and by
 * address, counted in the database; this one is counted in one step, so a
 * burst sent all at once is stopped before it reaches a password hash.
 */
export const limitOpenWrites: RequestHandler = async (req, _res, next) => {
  if (req.method === "POST" && req.ip && OPEN_TO_ANYONE.test(req.path)) {
    const limit = await setting("limits.open_writes_per_minute.address");
    if (!(await claim(`open:${req.ip}`, limit, 60)))
      throw new AppError("RATE_LIMITED", "open writes from one address");
  }
  next();
};

/**
 * Bounds what one signed-in session may send (design 5.3 step 2): far
 * above anything a phone or a browser does, so it only ever stops a client
 * stuck in a loop, or a session being used by something that is not one.
 */
export async function countSessionRequest(sessionId: string): Promise<void> {
  const limit = await setting("limits.requests_per_minute.session");
  if (!(await claim(`session:${sessionId}`, limit, 60)))
    throw new AppError("RATE_LIMITED", "requests from one session");
}
