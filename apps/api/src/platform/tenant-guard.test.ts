import { afterAll, describe, expect, it } from "vitest";

import { dropTable, ownerDb, tenantTable } from "../../test/db";
import { tenantViolations } from "./tenant-guard";

const made: string[] = [];
afterAll(async () => {
  for (const name of made) await dropTable(name);
});

const own = (breaches: string[], names: string[]) =>
  breaches.filter((line) => names.some((name) => line.startsWith(`${name}:`)));

describe("tenant guard", () => {
  it("passes a table built the way the design says", async () => {
    const good = await tenantTable();
    made.push(good);
    expect(own(await tenantViolations(ownerDb), [good])).toEqual([]);
  });

  it("passes the migrated schema", async () => {
    const theirs = await tenantViolations(ownerDb);
    expect(theirs.filter((line) => !line.startsWith("t_"))).toEqual([]);
  });

  it("names every breach", async () => {
    const parent = await tenantTable();
    const bare = `bare_${parent.slice(2)}`;
    const loose = `loose_${parent.slice(2)}`;
    made.push(parent, bare, loose);
    await ownerDb.$executeRawUnsafe(
      `CREATE TABLE ${bare} (business_id uuid, id uuid PRIMARY KEY)`,
    );
    await ownerDb.$executeRawUnsafe(`
      CREATE TABLE ${loose} (
        business_id uuid NOT NULL, id uuid NOT NULL, parent_id uuid,
        PRIMARY KEY (business_id, id),
        CONSTRAINT ${loose}_parent FOREIGN KEY (parent_id) REFERENCES ${bare} (id))`);
    await ownerDb.$executeRawUnsafe(
      `ALTER TABLE ${loose} ENABLE ROW LEVEL SECURITY`,
    );

    expect(own(await tenantViolations(ownerDb), [bare, loose])).toEqual(
      [
        `${bare}: business_id may be null`,
        `${bare}: has no policy`,
        `${bare}: no unique key on (business_id, id)`,
        `${bare}: row-level security is not enabled`,
        `${bare}: row-level security is not forced`,
        `${loose}: ${loose}_parent reaches ${bare} without business_id`,
        `${loose}: has no policy`,
        `${loose}: row-level security is not forced`,
      ].sort(),
    );
  });
});
