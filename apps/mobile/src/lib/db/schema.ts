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
  // The catalogue as the server keeps it (design 7.4, 7.10): products,
  // their variants, and the units each is sold in, pulled as they change.
  // A variant keeps the name, price and stock the counter reads, worked out
  // from these after each pull. Rows held from before stay sellable until
  // the first pull brings them again under the same ids. Cost is filled in
  // only on a phone whose signed-in member may see cost.
  `
  CREATE TABLE categories (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL
  );
  CREATE TABLE products (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL,
    category_id TEXT, status TEXT NOT NULL, image_url TEXT
  );
  CREATE TABLE units (
    id TEXT PRIMARY KEY, variant_id TEXT NOT NULL, name TEXT NOT NULL,
    factor TEXT NOT NULL, price TEXT NOT NULL, barcode TEXT,
    status TEXT NOT NULL
  );
  CREATE INDEX units_variant ON units(variant_id);
  CREATE INDEX units_barcode ON units(barcode);
  ALTER TABLE variants ADD COLUMN product_id TEXT;
  ALTER TABLE variants ADD COLUMN variant_name TEXT;
  ALTER TABLE variants ADD COLUMN base_unit TEXT NOT NULL DEFAULT 'piece';
  ALTER TABLE variants ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';
  ALTER TABLE variants ADD COLUMN reorder_at TEXT;
  ALTER TABLE variants ADD COLUMN average_cost TEXT;
  `,
  // Customers (design 7.17): one a phone number. One added here with no
  // network waits in the queue like a sale, and is the same customer when
  // the server hears of them.
  `
  CREATE TABLE customers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE
  );
  CREATE INDEX customers_name ON customers(name COLLATE NOCASE);
  `,
  // Sales by selling unit, with discounts, a customer and any mix of ways
  // to pay (design 7.9). The record is the sale exactly as it was queued
  // for the server, so the phone can show it whole with no network. A line
  // remembers its unit, which is what recent items are read from.
  `
  ALTER TABLE sales ADD COLUMN record TEXT;
  ALTER TABLE sales ADD COLUMN receipt_token TEXT;
  ALTER TABLE sales ADD COLUMN customer_id TEXT;
  ALTER TABLE sale_lines ADD COLUMN unit_id TEXT;
  `,
  // What a product is taxed under (design 7.23): none for the business's
  // default category. The rules themselves are kept with the settings.
  `
  ALTER TABLE products ADD COLUMN tax_category_id TEXT;
  `,
  // What each member may do here, as the server last worked it out: a list
  // of permissions. Null until the next sync, when their role's usual holds.
  `
  ALTER TABLE staff ADD COLUMN permissions TEXT;
  `,
  // What the server last answered for each page, so a page opens at once
  // after the app was closed. It is read afresh every time: none of it is
  // a record of anything.
  `
  CREATE TABLE answers (
    key TEXT PRIMARY KEY, owner TEXT NOT NULL, value TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX sales_occurred ON sales(occurred_at);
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
