/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";

import type { Db, Param } from "../src/lib/db/db";
import { migrate, MIGRATIONS } from "../src/lib/db/schema";

/** In-memory SQLite with the app's real schema, for tests. */
export async function testDb(
  migrations: readonly string[] = MIGRATIONS,
): Promise<Db> {
  const d = new DatabaseSync(":memory:");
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
    async tx(fn) {
      d.exec("BEGIN");
      try {
        const result = await fn();
        d.exec("COMMIT");
        return result;
      } catch (error) {
        d.exec("ROLLBACK");
        throw error;
      }
    },
  };
  await migrate(db, migrations);
  return db;
}
