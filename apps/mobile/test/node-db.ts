/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";

import type { Db, Param } from "../src/lib/db/db";
import { migrate, MIGRATIONS } from "../src/lib/db/schema";

/** In-memory SQLite with the app's real schema, for tests. */
export async function testDb(
  migrations: readonly string[] = MIGRATIONS,
): Promise<Db> {
  const d = new DatabaseSync(":memory:");
  let queue: Promise<unknown> = Promise.resolve();
  const db: Db = {
    exec(sql) {
      d.exec(sql);
      return Promise.resolve();
    },
    run(sql, params: Param[] = []) {
      return Promise.resolve({
        changes: Number(d.prepare(sql).run(...params).changes),
      });
    },
    all<T>(sql: string, params: Param[] = []) {
      return Promise.resolve(d.prepare(sql).all(...params) as T[]);
    },
    get<T>(sql: string, params: Param[] = []) {
      return Promise.resolve(d.prepare(sql).get(...params) as T | undefined);
    },
    // One at a time, as on the phone (src/lib/db/expo.ts).
    tx(fn) {
      const run = queue.then(async () => {
        d.exec("BEGIN");
        try {
          const result = await fn();
          d.exec("COMMIT");
          return result;
        } catch (error) {
          d.exec("ROLLBACK");
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  await migrate(db, migrations);
  return db;
}
