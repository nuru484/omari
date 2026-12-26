import { AppError } from "@omari/core";
import type { Request, RequestHandler } from "express";

import { env } from "./config";
import { logger } from "./logging";
import { claim } from "./rate-limit";

/*
 * Whether a person, and not a script, is behind a public form: Cloudflare
 * Turnstile's token, checked with Cloudflare. With no key set there is no
 * check, and the limits on each number and address carry the load alone.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The header a browser's form, or the web server for it, sends the token in. */
const HEADER = "x-human-check";

type Fetcher = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "json" | "ok">>;

/**
 * Asks Cloudflare about a token. One it refuses is refused. When it cannot
 * be reached at all the form goes on under its limits: an outage of
 * theirs must not keep every shop from signing in or being paid.
 */
export async function isHuman(
  token: string | undefined,
  ip: string | undefined,
  secret = env.TURNSTILE_SECRET_KEY,
  fetcher: Fetcher = fetch,
): Promise<boolean> {
  if (!secret) return true;
  if (!token || token.length > 2048) return false;
  try {
    const answer = await fetcher(VERIFY_URL, {
      body: new URLSearchParams({
        response: token,
        secret,
        ...(ip ? { remoteip: ip } : {}),
      }),
      method: "POST",
      signal: AbortSignal.timeout(5000),
    });
    if (!answer.ok) throw new Error("no answer from the human check");
    return ((await answer.json()) as { success?: unknown }).success === true;
  } catch (error) {
    logger.warn({ err: error }, "human check not made: it is away");
    return true;
  }
}

/** Refuses a request no person is seen behind: signing in, and asking for a code by text. */
export async function demandHuman(req: Request): Promise<void> {
  if (!(await isHuman(req.get(HEADER), req.ip)))
    throw new AppError("HUMAN_CHECK_REQUIRED");
}

/** Payments one address, and one sticker, may start in ten minutes before each is checked. */
const FREE_FROM_ADDRESS = 5;
const FREE_AT_TOKEN = 30;

/**
 * Only once an address or a shop's code is busier than people make it
 * (design 7.13), so a customer paying at a counter never meets a check and
 * the page works with no script.
 */
export const requireHumanWhenBusy: RequestHandler = async (req, _res, next) => {
  const places = await Promise.all([
    claim(`human:address:${req.ip ?? ""}`, FREE_FROM_ADDRESS, 600),
    claim(`human:token:${String(req.params.token)}`, FREE_AT_TOKEN, 600),
  ]);
  if (places.includes(null)) await demandHuman(req);
  next();
};
