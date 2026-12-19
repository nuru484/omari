import type { TestProject } from "vitest/node";

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { TEST_TERMS } from "./legal";

/**
 * Brings the test database up to the migrations before the suite runs,
 * publishes the terms an application must accept if none are there yet, and
 * opens the starting plan so tests about other things never meet a limit.
 */
export default function setup(project: TestProject): void {
  const prisma = (args: string[], input?: string) =>
    execFileSync("npx", ["prisma", ...args], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        ...process.env,
        MIGRATE_DATABASE_URL: project.config.env.MIGRATE_DATABASE_URL,
      },
      input,
      stdio: "pipe",
    });
  prisma(["migrate", "deploy"]);
  prisma(
    ["db", "execute", "--stdin"],
    `INSERT INTO legal_document (id, kind, version, body)
     SELECT gen_random_uuid(), 'TERMS', '${TEST_TERMS}', '# Terms for tests'
     WHERE NOT EXISTS (SELECT 1 FROM legal_document WHERE kind = 'TERMS');`,
  );
  // The plan a new business starts on is shared by every test, and most
  // tests are not about plans: here it costs nothing and limits nothing. A
  // test about prices or limits puts its business on a plan of its own
  // (`onPlan`).
  prisma(
    ["db", "execute", "--stdin"],
    `UPDATE plan SET price = 0, max_branches = NULL, max_staff = NULL,
       max_devices = NULL WHERE is_default;`,
  );
  // Every test file pays from the same few scripted numbers into one
  // database, far more often than a person would, and many of them from
  // this machine's one address: the payment page's limits, and the limit
  // on what one address may send to the open routes, are set as wide as
  // they go here. The limits themselves are tested with the real figures,
  // read without touching this table.
  prisma(
    ["db", "execute", "--stdin"],
    `INSERT INTO platform_setting (key, value, updated_at) VALUES
       ('limits.open_writes_per_minute.address', '100000', now()),
       ('pay.prompts_per_10_minutes.address', '5000', now()),
       ('pay.prompts_per_10_minutes.number', '1000', now()),
       ('pay.prompts_per_10_minutes.sale', '100', now()),
       ('pay.prompts_per_10_minutes.shop_code', '5000', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`,
  );
}
