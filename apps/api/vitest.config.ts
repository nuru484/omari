import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

// The suite runs against the TEST_* database and Redis from .env (or the environment).
const dotenv = fileURLToPath(new URL(".env", import.meta.url));
const file = existsSync(dotenv) ? parseEnv(readFileSync(dotenv, "utf8")) : {};
const from = (name: string) => process.env[name] ?? file[name] ?? "";
const env = {
  DATABASE_URL: from("TEST_DATABASE_URL"),
  LOG_LEVEL: "silent",
  MEMORY_PROVIDER_SECRET: "memory-provider-test-secret",
  MIGRATE_DATABASE_URL: from("TEST_MIGRATE_DATABASE_URL"),
  NODE_ENV: "test",
  OPS_DATABASE_URL: from("TEST_OPS_DATABASE_URL"),
  REDIS_URL: from("TEST_REDIS_URL"),
};

export default defineConfig({
  test: {
    env,
    globalSetup: fileURLToPath(new URL("test/migrate.ts", import.meta.url)),
  },
});
