import type { Db } from "./db";

/*
 * The phone's local schema. Each migration runs once, in order, tracked by
 * PRAGMA user_version. A released migration is never edited: an installed
 * app has already run it, so a change is a new entry at the end.
 */
export const MIGRATIONS: string[] = [
  `CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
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
