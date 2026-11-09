import type { Request, RequestHandler } from "express";

import { AppError } from "@omari/core";
import { createHash } from "node:crypto";

import { Prisma } from "../../generated/prisma/client";
import { appDb, type Db } from "./db";
import { logger } from "./logging";

const KEY = /^[\w.-]{8,120}$/;
const KEPT_MS = 24 * 3600_000;
// Longer than any request may run, so a key held by a request that died frees itself.
const HELD_MS = 2 * 60_000;

const fingerprintOf = (req: Request): string =>
  createHash("sha256")
    .update(`${req.method}\n${req.originalUrl.split("?")[0] ?? ""}\n`)
    .update(JSON.stringify(req.body ?? null))
    .digest("hex");

/**
 * Idempotency-Key on a mutating route (design 6.9). The first request with a
 * key holds it; a second gets REQUEST_IN_PROGRESS while the first runs, its
 * stored answer for 24 hours after a success, or IDEMPOTENCY_KEY_REUSED if
 * the request differs. A refusal or failure changed nothing, so it lets the
 * key go. `scopeOf` names the verified actor; a key is never shared across actors.
 */
export function idempotent(
  scopeOf: (req: Request) => string | undefined,
  options: { required?: boolean } = {},
  db: Db = appDb,
): RequestHandler {
  return (req, res, next) => {
    const key = req.get("idempotency-key");
    if (!key) {
      next(
        options.required
          ? new AppError("VALIDATION_FAILED", "Idempotency-Key required")
          : undefined,
      );
      return;
    }
    if (!KEY.test(key)) {
      next(
        new AppError(
          "VALIDATION_FAILED",
          "Idempotency-Key must be 8 to 120 of [A-Za-z0-9_.-]",
        ),
      );
      return;
    }
    const scope = scopeOf(req);
    if (!scope) {
      next(
        new AppError("UNAUTHENTICATED", "idempotent route without an actor"),
      );
      return;
    }
    const fingerprint = fingerprintOf(req);
    const id = { scope_key: { key, scope } };

    void (async () => {
      const now = new Date();
      const held = await db.idempotencyRecord.createMany({
        data: [
          {
            expiresAt: new Date(now.getTime() + HELD_MS),
            fingerprint,
            key,
            scope,
          },
        ],
        skipDuplicates: true,
      });
      if (held.count === 0) {
        const stored = await db.idempotencyRecord.findUnique({ where: id });
        if (stored && stored.expiresAt > now) {
          if (stored.fingerprint !== fingerprint)
            throw new AppError("IDEMPOTENCY_KEY_REUSED");
          if (stored.statusCode === null)
            throw new AppError("REQUEST_IN_PROGRESS");
          res.setHeader("idempotent-replayed", "true");
          res.status(stored.statusCode).json(stored.responseBody);
          return;
        }
        // Expired, or held by a request that died: one request alone takes it over.
        const taken = await db.idempotencyRecord.updateMany({
          data: {
            expiresAt: new Date(now.getTime() + HELD_MS),
            fingerprint,
            responseBody: Prisma.DbNull,
            statusCode: null,
          },
          where: { expiresAt: { lte: now }, key, scope },
        });
        if (taken.count === 0) throw new AppError("REQUEST_IN_PROGRESS");
      }

      let settled = false;
      const release = () => {
        settled = true;
        db.idempotencyRecord
          .deleteMany({ where: { key, scope, statusCode: null } })
          .catch((error: unknown) => {
            logger.error({ err: error }, "idempotency key not released");
          });
      };
      const send = res.json.bind(res);
      // A success is stored before it is sent, so a client that retries after
      // hearing it always gets the stored answer back.
      res.json = (body: unknown) => {
        if (settled) return send(body);
        if (res.statusCode >= 300) {
          release();
          return send(body);
        }
        settled = true;
        db.idempotencyRecord
          .update({
            data: {
              expiresAt: new Date(Date.now() + KEPT_MS),
              responseBody: body ?? Prisma.JsonNull,
              statusCode: res.statusCode,
            },
            where: id,
          })
          .catch((error: unknown) => {
            logger.error({ err: error }, "idempotent response not stored");
          })
          .finally(() => send(body));
        return res;
      };
      res.on("close", () => {
        if (!settled) release();
      });
      next();
    })().catch(next);
  };
}

/** Deletes records past their time. Scheduled hourly. */
export const sweepIdempotency = async (db: Db = appDb): Promise<number> =>
  (
    await db.idempotencyRecord.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    })
  ).count;
