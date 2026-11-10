import type { Db } from "./db";

/*
 * The phone's local schema. Each migration runs once, in order, tracked by
 * PRAGMA user_version. A released migration is never edited: an installed
 * app has already run it, so a change is a new entry at the end.
 */
export const MIGRATIONS: string[] = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // Selling offline (design 7.10). Money and quantities are kept as strings
  // of digits, as on the wire: SQLite hands integers back as doubles.
  // Foreign keys are declared for the reader; pulled rows arrive in the
  // server's order, so they are not enforced.
  `
  CREATE TABLE variants (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, price TEXT NOT NULL,
    on_hand TEXT NOT NULL
  );
  CREATE TABLE sales (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, total TEXT NOT NULL,
    occurred_at TEXT NOT NULL, sync TEXT NOT NULL DEFAULT 'waiting',
    reject_code TEXT
  );
  CREATE TABLE sale_lines (
    id TEXT PRIMARY KEY, sale_id TEXT NOT NULL REFERENCES sales(id),
    variant_id TEXT NOT NULL, name TEXT NOT NULL, quantity TEXT NOT NULL,
    unit_price TEXT NOT NULL, line_total TEXT NOT NULL
  );
  CREATE INDEX sale_lines_sale ON sale_lines(sale_id);
  CREATE TABLE ops (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL, schema_version INTEGER NOT NULL,
    occurred_at TEXT NOT NULL, payload TEXT NOT NULL
  );
  `,
  // Digital sales (design 7.11). pay_state is the server's last word on the
  // payment and pay_token is what the QR carries; both are null for cash.
  `
  ALTER TABLE sales ADD COLUMN pay_state TEXT;
  ALTER TABLE sales ADD COLUMN pay_token TEXT;
  `,
  // The branch's staff who can be switched to on this phone, with what
  // checks each PIN offline and how many wrong tries they have had here
  // (design 6.2). A sale remembers who made it.
  `
  CREATE TABLE staff (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
    pin_salt TEXT NOT NULL, pin_verifier TEXT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE sales ADD COLUMN staff_id TEXT;
  `,
];

export async function migrate(
  db: Db,
  migrations: readonly string[] = MIGRATIONS,
): Promise<void> {
  const row = await db.get<{ user_version: number }>("PRAGMA user_version");
  for (let v = row?.user_version ?? 0; v < migrations.length; v++) {
    const sql = migrations[v];
    if (sql === undefined) return;
    await db.tx(async () => {
      await db.exec(sql);
      await db.exec(`PRAGMA user_version = ${String(v + 1)}`);
    });
  }
}

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.get<{ value: string }>(
    "SELECT value FROM meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export async function setMeta(db: Db, key: string, value: string) {
  await db.run(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}
