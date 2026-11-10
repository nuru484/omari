import type { RequestHandler } from "express";

import { AppError, isVersionBelow, zAppVersion } from "@omari/core";

/**
 * Refuses an app older than the minimum, for what an old app must not start:
 * a new digital sale (design 3.8). Sync is never behind this, so a sale
 * recorded offline is not stranded by a forced update. An app that does not
 * say its version is treated as too old.
 */
export function requireCurrentApp(minimum: string): RequestHandler {
  return (req, _res, next) => {
    const version = zAppVersion.safeParse(req.get("x-app-version"));
    if (!version.success || isVersionBelow(version.data, minimum))
      throw new AppError("APP_VERSION_TOO_OLD");
    next();
  };
}
