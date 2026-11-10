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
  /**
   * Seals fields such as the Ghana Card number: 32 random bytes in base64
   * (openssl rand -base64 32). Losing it loses those fields.
   */
  FIELD_ENCRYPTION_KEY: z
    .string()
    .refine(
      (value) => Buffer.from(value, "base64").length === 32,
      "FIELD_ENCRYPTION_KEY must be 32 bytes in base64",
    ),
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
  /**
   * Where a payment provider reaches this API from outside, for its
   * events. Unset, events are sent to this machine itself, which only the
   * memory provider can do.
   */
  PUBLIC_API_URL: optional(z.url()),
  REDIS_URL: z.url(),
  /** Read by Sentry with SENTRY_ENVIRONMENT and SENTRY_RELEASE. Unset turns it off. */
  SENTRY_DSN: optional(z.url()),
  /** Where private files are kept on this machine, relative to the API. */
  STORAGE_DIR: z.string().min(1).default(".storage"),
  /**
   * The shared USSD code customers dial, such as *920*77#, once a gateway
   * serves one. Unset, no screen or sticker mentions USSD.
   */
  USSD_DIAL_CODE: optional(z.string().regex(/^\*\d{2,4}(\*\d{1,4})*#$/)),
  /** Proxy hops in front of the API, so req.ip is the client's address. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

export const env = Env.refine(
  (value) =>
    value.NODE_ENV !== "production" ||
    value.MEMORY_PROVIDER_SECRET === undefined,
  "The memory provider confirms payments nobody made: never set MEMORY_PROVIDER_SECRET in production",
).parse(process.env);
