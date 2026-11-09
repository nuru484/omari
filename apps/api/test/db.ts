import { newId } from "@omari/core";
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../generated/prisma/client";

/** omari_owner, for the DDL a test needs. Row-level security still applies to it. */
export const ownerDb = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.MIGRATE_DATABASE_URL ?? "",
  }),
});

/** A tenant table built the way every migration must build one, dropped by the caller. */
export async function tenantTable(): Promise<string> {
  const name = `t_${newId().replaceAll("-", "").slice(-12)}`;
  await ownerDb.$executeRawUnsafe(`
    CREATE TABLE ${name} (
      business_id uuid NOT NULL,
      id uuid NOT NULL,
      note text,
      PRIMARY KEY (business_id, id)
    )`);
  await ownerDb.$executeRawUnsafe(
    `ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY`,
  );
  await ownerDb.$executeRawUnsafe(
    `CREATE POLICY ${name}_tenant ON ${name} USING (business_id = app_business_id())`,
  );
  await ownerDb.$executeRawUnsafe(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ${name} TO omari_app`,
  );
  return name;
}

export const dropTable = (name: string) =>
  ownerDb.$executeRawUnsafe(`DROP TABLE IF EXISTS ${name} CASCADE`);
