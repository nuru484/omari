import { defineConfig } from "prisma/config";

// Migrations run as omari_owner on the direct address: they hold a session
// advisory lock, which a transaction-mode pooler would leak.
export default defineConfig({
  datasource: process.env.MIGRATE_DATABASE_URL
    ? { url: process.env.MIGRATE_DATABASE_URL }
    : {},
  migrations: { path: "prisma/migrations" },
  schema: "prisma/schema.prisma",
});
