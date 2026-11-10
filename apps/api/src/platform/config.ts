import { zAppVersion } from "@omari/core";
import { z } from "zod";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );

const Env = z.object({
  /** Signs access tokens and derives CSRF tokens. Rotating it signs everyone out. */
  AUTH_SECRET: z.string().min(32),
  DATABASE_URL: z.url(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  /**
   * How long the memory provider's pretend customer takes to approve, in
   * milliseconds. Unset, it answers only when a test sends the event.
   */
  MEMORY_PROVIDER_CONFIRM_MS: optional(z.coerce.number().int().min(0)),
  /** Signs the memory provider's events. Set only where no real money moves. */
  MEMORY_PROVIDER_SECRET: optional(z.string().min(16)),
  /** The oldest app version still served; raised when a release must be left behind. */
  MIN_APP_VERSION: zAppVersion.default("0.0.0"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  OPS_DATABASE_URL: z.url(),
  PORT: z.coerce.number().int().positive().default(4000),
  REDIS_URL: z.url(),
  /** Read by Sentry with SENTRY_ENVIRONMENT and SENTRY_RELEASE. Unset turns it off. */
  SENTRY_DSN: optional(z.url()),
  /** Proxy hops in front of the API, so req.ip is the client's address. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

export const env = Env.refine(
  (value) =>
    value.NODE_ENV !== "production" ||
    value.MEMORY_PROVIDER_SECRET === undefined,
  "The memory provider confirms payments nobody made: never set MEMORY_PROVIDER_SECRET in production",
).parse(process.env);
