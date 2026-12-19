import type { RequestHandler } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * The web forwards browsers' calls, so they all arrive from the web's own
 * address and would share one allowance (design 5.3). The web names the
 * visitor in `x-omari-client` and proves itself with the key both sides
 * hold; anyone else naming a visitor is ignored. Without a key nobody is
 * trusted.
 */
export function clientAddress(key: string | undefined): RequestHandler {
  const expected = key ? digest(key) : null;
  return (req, _res, next) => {
    const shown = req.get("x-omari-proxy-key");
    const named = req.get("x-omari-client");
    if (
      expected &&
      shown &&
      named &&
      isIP(named) &&
      timingSafeEqual(digest(shown), expected)
    )
      Object.defineProperty(req, "ip", { value: named });
    next();
  };
}
