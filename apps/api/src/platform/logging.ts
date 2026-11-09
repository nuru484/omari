import type { RequestHandler } from "express";

import { newId } from "@omari/core";
import * as Sentry from "@sentry/node";
import { AsyncLocalStorage } from "node:async_hooks";
import { pino } from "pino";

import { env } from "./config";

Sentry.init({ dsn: env.SENTRY_DSN });

interface Context {
  ip?: string | undefined;
  requestId: string;
}

const store = new AsyncLocalStorage<Context>();

/** The request or job being served, for logs and audit entries. */
export const currentContext = (): Context | undefined => store.getStore();
export const withContext = <T>(context: Context, work: () => T): T =>
  store.run(context, work);

export const logger = pino({
  level: env.LOG_LEVEL,
  mixin: () => {
    const context = store.getStore();
    return context ? { requestId: context.requestId } : {};
  },
  redact: ["*.password", "*.otp", "*.phone", "*.token", "*.pin"],
});

/** A failure someone must look at: logged and sent to Sentry. */
export function reportError(
  error: unknown,
  details: Record<string, unknown> = {},
  message = "unexpected error",
): void {
  logger.error({ ...details, err: error }, message);
  Sentry.captureException(error, { extra: details });
}

/** A condition someone must look at that is not an exception. */
export function alert(
  message: string,
  details: Record<string, unknown> = {},
): void {
  logger.error(details, message);
  Sentry.captureMessage(message, { extra: details, level: "error" });
}

const REQUEST_ID = /^[\w.-]{8,80}$/;

// Pay and receipt tokens travel in paths; a log line never carries one.
const loggablePath = (url: string) =>
  (url.split("?")[0] ?? "").replace(/\/[0-9A-Za-z]{20,}(?=\/|$)/g, "/:token");

/** Gives each request an id, binds it for the request's lifetime and logs the outcome. */
export const requestContext: RequestHandler = (req, res, next) => {
  const given = req.get("x-request-id");
  const requestId = given && REQUEST_ID.test(given) ? given : newId();
  res.setHeader("x-request-id", requestId);
  const started = performance.now();
  res.on("finish", () => {
    withContext({ requestId }, () => {
      logger.info(
        {
          method: req.method,
          ms: Math.round(performance.now() - started),
          path: loggablePath(req.originalUrl),
          status: res.statusCode,
        },
        "request",
      );
    });
  });
  withContext({ ip: req.ip, requestId }, next);
};
