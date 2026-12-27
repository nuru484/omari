import { zAppVersion, zPhone } from "@omari/core";
import { z } from "zod";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );

// The secrets .env.example hands every developer: never production's.
const EXAMPLE_AUTH_SECRET = "auth-secret-local-development-only-0000";
const EXAMPLE_FIELD_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

const Env = z.object({
  /** Arkesel's API key: the second SMS provider, or the only one. */
  ARKESEL_API_KEY: optional(z.string().min(8)),
  /** Signs access tokens and derives CSRF tokens. Rotating it signs everyone out. */
  AUTH_SECRET: z.string().min(32),
  DATABASE_URL: z.url(),
  /**
   * The most database connections each of a process's two roles may hold.
   * Processes times two times this stays under what the database allows.
   */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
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
  /**
   * How this server names itself to the map service (GEOCODER_URL), sent as
   * its User-Agent: the service's usage policy asks every caller for an
   * application name and an address it can write to.
   */
  GEOCODER_CONTACT: optional(z.string().min(3).max(120)),
  /**
   * The map service that names the place at a point, for "use my current
   * location": a Nominatim server, such as OpenStreetMap's own at
   * https://nominatim.openstreetmap.org, which is free within its usage
   * policy. Unset, a point is still kept and the place is typed by hand.
   */
  GEOCODER_URL: optional(z.url()),
  /** Frog's (Wigal's) API key and the username it belongs to. */
  FROG_API_KEY: optional(z.string().min(8)),
  FROG_USERNAME: optional(z.string().min(1)),
  /** Hubtel's SMS client id and secret, from its Programmable SMS keys. */
  HUBTEL_SMS_CLIENT_ID: optional(z.string().min(4)),
  HUBTEL_SMS_CLIENT_SECRET: optional(z.string().min(4)),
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
  /**
   * This server's own public address, for a provider that answers only the
   * addresses it was told of (Hubtel). Shown to an owner adding their keys.
   */
  OUTBOUND_IP: optional(z.ipv4()),
  /**
   * Omari's own Paystack account: set, it takes mobile money for every shop
   * without an account of its own, in place of the memory provider.
   */
  PAYSTACK_SECRET_KEY: optional(z.string().regex(/^sk_(test|live)_\S{10,}$/)),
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
  /**
   * Where customers open payment pages, receipts and stop links: the
   * address text messages carry. Production must name its own.
   */
  PUBLIC_PAY_URL: z.url().default("http://localhost:3100"),
  REDIS_URL: z.url(),
  /**
   * How text messages leave: "log" writes them to the terminal and sends
   * nothing; "frog", "arkesel" and "hubtel" send through that provider;
   * "failover" sends through Frog and falls back to Arkesel when Frog
   * fails. The console may choose another whose keys are set.
   */
  SMS_PROVIDER: z
    .enum(["log", "frog", "arkesel", "hubtel", "failover"])
    .default("log"),
  /** The sender name Omari's own messages carry, registered with the provider. */
  SMS_SENDER_ID: z
    .string()
    .regex(/^[A-Za-z0-9 ]{3,11}$/)
    .default("Omari"),
  /**
   * The secret in the address the SMS providers post delivery reports to
   * (/v1/webhooks/sms/<provider>/<secret>): they sign nothing, so the
   * address itself is what they must know. Unset, no report is taken.
   */
  SMS_WEBHOOK_SECRET: optional(z.string().min(24)),
  /** The number Help says to call, on the phone and the web. Unset, Help names none. */
  SUPPORT_PHONE: optional(zPhone),
  /** Read by Sentry with SENTRY_ENVIRONMENT and SENTRY_RELEASE. Unset turns it off. */
  SENTRY_DSN: optional(z.url()),
  /** Where private files are kept on this machine, relative to the API. */
  STORAGE_DIR: z.string().min(1).default(".storage"),
  /**
   * The shared USSD code customers dial, such as *920*77#, once a gateway
   * serves one. Unset, no screen or sticker mentions USSD.
   */
  USSD_DIAL_CODE: optional(z.string().regex(/^\*\d{2,4}(\*\d{1,4})*#$/)),
  /**
   * Cloudflare Turnstile's secret, for the check that a person is behind a
   * public form. Its site key is the web's NEXT_PUBLIC_TURNSTILE_SITE_KEY:
   * set both or neither. Unset, nobody is checked.
   */
  TURNSTILE_SECRET_KEY: optional(z.string().min(20)),
  /** Proxy hops in front of the API, so req.ip is the client's address. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /**
   * The key the web shows when it names the visitor a call came from. Unset,
   * the API believes only the address it sees.
   */
  WEB_PROXY_KEY: optional(z.string().min(32)),
});

/** The environment's rules, production's own among them. */
export const zEnv = Env.refine(
  (value) =>
    value.NODE_ENV !== "production" ||
    value.MEMORY_PROVIDER_SECRET === undefined,
  "The memory provider confirms payments nobody made: never set MEMORY_PROVIDER_SECRET in production",
)
  .refine(
    (value) =>
      value.NODE_ENV !== "production" ||
      (value.AUTH_SECRET !== EXAMPLE_AUTH_SECRET &&
        value.FIELD_ENCRYPTION_KEY !== EXAMPLE_FIELD_KEY),
    "AUTH_SECRET or FIELD_ENCRYPTION_KEY is the example from .env.example, which anyone can read: make your own",
  )
  .refine(
    (value) =>
      value.NODE_ENV !== "production" ||
      !value.PAYSTACK_SECRET_KEY?.startsWith("sk_test_"),
    "PAYSTACK_SECRET_KEY is a test key: it confirms payments nobody made",
  )
  .refine(
    (value) => value.NODE_ENV !== "production" || value.SMS_PROVIDER !== "log",
    "Production sends real text messages: set SMS_PROVIDER to frog, arkesel, hubtel or failover",
  )
  .refine(
    (value) =>
      value.NODE_ENV !== "production" ||
      !/\/\/(localhost|127\.)/.test(value.PUBLIC_PAY_URL),
    "Text messages carry links to PUBLIC_PAY_URL: set it to the address customers open",
  )
  .refine(
    (value) => !value.GEOCODER_URL || Boolean(value.GEOCODER_CONTACT),
    "GEOCODER_URL needs GEOCODER_CONTACT: the map service asks who is calling",
  )
  .refine((value) => {
    const frog = value.FROG_API_KEY && value.FROG_USERNAME;
    const needs = {
      arkesel: Boolean(value.ARKESEL_API_KEY),
      failover: Boolean(frog && value.ARKESEL_API_KEY),
      frog: Boolean(frog),
      hubtel: Boolean(
        value.HUBTEL_SMS_CLIENT_ID && value.HUBTEL_SMS_CLIENT_SECRET,
      ),
      log: true,
    };
    return needs[value.SMS_PROVIDER];
  }, "SMS_PROVIDER names a provider whose key is not set (FROG_API_KEY and FROG_USERNAME, ARKESEL_API_KEY, HUBTEL_SMS_CLIENT_ID and HUBTEL_SMS_CLIENT_SECRET)");

export const env = zEnv.parse(process.env);
