import { z } from "zod";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );

const Env = z.object({
  DATABASE_URL: z.url(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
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

export const env = Env.parse(process.env);
