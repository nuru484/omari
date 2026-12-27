import { newId } from "@omari/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dropTable, tenantTable } from "../../test/db";
import { appDb, withTenant } from "./db";

let table: string;
const a = newId();
const b = newId();

beforeAll(async () => {
  table = await tenantTable();
  await withTenant(a, (tx) =>
    tx.$executeRawUnsafe(
      `INSERT INTO ${table} VALUES ($1, $2, 'a')`,
      a,
      newId(),
    ),
  );
  await withTenant(b, (tx) =>
    tx.$executeRawUnsafe(
      `INSERT INTO ${table} VALUES ($1, $2, 'b')`,
      b,
      newId(),
    ),
  );
});
afterAll(() => dropTable(table));

const notes = (rows: unknown) =>
  (rows as { note: string }[]).map((row) => row.note);

describe("withTenant", () => {
  it("shows a business only its own rows", async () => {
    expect(
      notes(
        await withTenant(a, (tx) =>
          tx.$queryRawUnsafe(`SELECT note FROM ${table}`),
        ),
      ),
    ).toEqual(["a"]);
    expect(
      notes(
        await withTenant(b, (tx) =>
          tx.$queryRawUnsafe(`SELECT note FROM ${table}`),
        ),
      ),
    ).toEqual(["b"]);
  });

  it("shows nothing outside a business's transaction", async () => {
    expect(await appDb.$queryRawUnsafe(`SELECT note FROM ${table}`)).toEqual(
      [],
    );
  });

  it("refuses to write a row for another business", async () => {
    await expect(
      withTenant(a, (tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO ${table} VALUES ($1, $2, 'x')`,
          b,
          newId(),
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot change or remove another business's rows", async () => {
    const changed = await withTenant(a, (tx) =>
      tx.$executeRawUnsafe(`UPDATE ${table} SET note = 'hit'`),
    );
    const removed = await withTenant(a, (tx) =>
      tx.$executeRawUnsafe(`DELETE FROM ${table} WHERE note = 'b'`),
    );
    expect([changed, removed]).toEqual([1, 0]);
    expect(
      notes(
        await withTenant(b, (tx) =>
          tx.$queryRawUnsafe(`SELECT note FROM ${table}`),
        ),
      ),
    ).toEqual(["b"]);
  });

  it("does not leak the business to the next transaction on the connection", async () => {
    await withTenant(a, async () => undefined);
    const [row] = await appDb.$queryRaw<
      { id: null | string }[]
    >`SELECT app_business_id() AS id`;
    expect(row?.id).toBeNull();
  });

  it("refuses a business id that is not a UUID", () => {
    expect(() => withTenant("a' OR true", async () => undefined)).toThrow(
      /business id/,
    );
  });
});

describe("omari_app", () => {
  it("is bounded to 30 seconds per statement and transaction", async () => {
    const show = async (setting: string) =>
      (
        await appDb.$queryRawUnsafe<Record<string, string>[]>(`SHOW ${setting}`)
      )[0]?.[setting];
    expect(await show("statement_timeout")).toBe("30s");
    expect(await show("transaction_timeout")).toBe("30s");
  });

  it("is held to the limit a use case asks for, in place of the usual one", async () => {
    // Shorter than usual, so the test need not wait: the same clock is set.
    const long = withTenant(
      newId(),
      (tx) => tx.$executeRaw`SELECT pg_sleep(3)`,
      appDb,
      1_000,
    );
    await expect(long).rejects.toThrow();
    const [row] = await appDb.$queryRaw<{ transaction_timeout: string }[]>`
      SHOW transaction_timeout`;
    expect(row?.transaction_timeout).toBe("30s");
  });

  it("cannot bypass row-level security", async () => {
    const [row] = await appDb.$queryRaw<{ bypass: boolean }[]>`
      SELECT rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
    expect(row?.bypass).toBe(false);
  });
});
