import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      reportOnFailure: true,
      // Files no test opens count as well: they are the ones to see.
      include: ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.ts"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.d.ts", "apps/api/src/dev/**"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "node_modules/.cache/coverage",
      // A little under what each stood at on 27 December 2026: raise them as
      // it rises. Screens have none: they are walked, on the phone and in a
      // browser.
      thresholds: {
        "apps/api/src/**": { branches: 77, lines: 92 },
        "apps/api/src/modules/identity/**": { branches: 90, lines: 97 },
        "apps/api/src/modules/payments/**": { branches: 78, lines: 91 },
        "apps/api/src/modules/sales/**": { branches: 85, lines: 95 },
        "apps/api/src/modules/stock/**": { branches: 79, lines: 93 },
        "apps/mobile/src/lib/**": { branches: 64, lines: 70 },
        "apps/web/src/lib/**": { branches: 67, lines: 64 },
        "packages/core/src/**": { branches: 90, lines: 95 },
      },
    },
    projects: ["packages/*", "apps/*"],
  },
});
