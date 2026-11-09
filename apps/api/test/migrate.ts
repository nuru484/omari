import type { TestProject } from "vitest/node";

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Brings the test database up to the migrations before the suite runs. */
export default function setup(project: TestProject): void {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: {
      ...process.env,
      MIGRATE_DATABASE_URL: project.config.env.MIGRATE_DATABASE_URL,
    },
    stdio: "pipe",
  });
}
