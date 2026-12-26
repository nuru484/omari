import type { RequestHandler } from "express";

import { newId } from "@omari/core";
import * as Sentry from "@sentry/node";
import { AsyncLocalStorage } from "node:async_hooks";
import { pino } from "pino";

import { env } from "./config";

// A Ghana number, local or international; a Ghana Card number; and a
// token: 22 or more letters and digits with at least one of each, so
// words such as an error's class name, and ids, are left alone.
const PHONE = /(?:\+?233|\b0)\d{9}\b/g;
const CARD = /\bGHA-?\d{9}-?\d\b/gi;
const TOKEN = /\b(?=\w*\d)(?=\w*[A-Za-z])\w{22,}\b/g;

/** Text with phone numbers, Ghana Card numbers and tokens taken out. */
export const scrub = (text: string): string =>
  text
    .replace(CARD, "[card]")
    .replace(PHONE, "[phone]")
    .replace(TOKEN, "[token]");

const scrubDeep = (value: unknown): unknown => {
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map(scrubDeep);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, scrubDeep(inner)]),
    );
  return value;
};

/** An error as it is logged: its own words and stack, scrubbed. */
export const serializeError = (error: Error): unknown =>
  scrubDeep(pino.stdSerializers.err(error));

/** What goes to the error tracker, scrubbed the same way. */
export const scrubEvent = <T>(event: T): T => scrubDeep(event) as T;

Sentry.init({ beforeSend: scrubEvent, dsn: env.SENTRY_DSN });

interface Context {
  ip?: string | undefined;
  /** Rows a page, where the reader chose (see page-size). */
  pageSize?: number;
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
  redact: [
    ...["password", "otp", "phone", "msisdn", "token", "pin"].flatMap((key) => [
      key,
      `*.${key}`,
    ]),
  ],
  serializers: { err: serializeError },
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

// Pay and receipt tokens travel in paths, and so does the secret the SMS
// providers report to, whatever it is made of; a log line never carries one.
export const loggablePath = (url: string) =>
  (url.split("?")[0] ?? "")
    .replace(/(\/webhooks\/sms\/[^/]+\/).+/, "$1:secret")
    .replace(/\/[0-9A-Za-z]{20,}(?=\/|$)/g, "/:token");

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
