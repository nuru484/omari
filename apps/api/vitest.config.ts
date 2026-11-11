import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

// The suite runs against the TEST_* database and Redis from .env (or the environment).
const dotenv = fileURLToPath(new URL(".env", import.meta.url));
const file = existsSync(dotenv) ? parseEnv(readFileSync(dotenv, "utf8")) : {};
const from = (name: string) => process.env[name] ?? file[name] ?? "";
const env = {
  AUTH_SECRET: "auth-secret-for-the-test-suite-only",
  DATABASE_URL: from("TEST_DATABASE_URL"),
  // 32 zero bytes: a key for the test suite only.
  FIELD_ENCRYPTION_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  LOG_LEVEL: "silent",
  MEMORY_PROVIDER_SECRET: "memory-provider-test-secret",
  SMS_WEBHOOK_SECRET: "sms-webhook-test-secret-0123456789",
  USSD_DIAL_CODE: "*920*77#",
  MIGRATE_DATABASE_URL: from("TEST_MIGRATE_DATABASE_URL"),
  NODE_ENV: "test",
  OPS_DATABASE_URL: from("TEST_OPS_DATABASE_URL"),
  REDIS_URL: from("TEST_REDIS_URL"),
  STORAGE_DIR: join(tmpdir(), "omari-test-storage"),
  // Each test speaks from its own address through X-Forwarded-For, so the
  // per-IP limits of one test never meet another's.
  TRUST_PROXY: "1",
};

export default defineConfig({
  test: {
    env,
    // Every file shares one database and each sign-up hashes a password, so
    // a full run is slow in places; a test still fails on a wrong answer.
    testTimeout: 20_000,
    globalSetup: fileURLToPath(new URL("test/migrate.ts", import.meta.url)),
  },
});
