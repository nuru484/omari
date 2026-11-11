import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { zEnv } from "./config";

/*
 * Production refuses to start on a value only fit for a developer's
 * machine (build plan 9.1): the memory provider, the log SMS gateway, a
 * local pay address, and the example secrets anyone can read in the repo.
 */
const example = Object.fromEntries(
  readFileSync(join(__dirname, "../../.env.example"), "utf8")
    .split("\n")
    .filter((line) => /^[A-Z_]+=/.test(line))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
);

const production = {
  ...process.env,
  ARKESEL_API_KEY: "arkesel-key-for-test",
  AUTH_SECRET: randomBytes(48).toString("base64"),
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  MEMORY_PROVIDER_SECRET: undefined,
  NODE_ENV: "production",
  PUBLIC_PAY_URL: "https://pay.omari.test",
  SMS_PROVIDER: "arkesel",
};

describe("production's environment", () => {
  it("starts with its own secrets", () => {
    expect(zEnv.safeParse(production).success).toBe(true);
  });

  it("refuses the example secrets from the repository", () => {
    for (const key of ["AUTH_SECRET", "FIELD_ENCRYPTION_KEY"]) {
      const parsed = zEnv.safeParse({ ...production, [key]: example[key] });
      expect(parsed.success, key).toBe(false);
      expect(parsed.error?.issues[0]?.message).toMatch(/example/);
    }
  });
});
