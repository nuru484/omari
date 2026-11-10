import { defineConfig } from "vitest/config";

// Pure logic only (src/lib); screens and native modules are walked on the phone.
export default defineConfig({ test: { include: ["src/lib/**/*.test.ts"] } });
