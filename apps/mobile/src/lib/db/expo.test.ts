/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

// Behaves like expo-sqlite's native module: every open of a name gets the
// same connection, which outlives a Fast Refresh, and an open database
// cannot be deleted.
const connections = new Map<string, { db: DatabaseSync; refs: number }>();
const keys: string[] = [];
let cipher: string | null = "4.6.1";
vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: (name: string) => {
    const c = connections.get(name) ?? {
      db: new DatabaseSync(":memory:"),
      refs: 0,
    };
    connections.set(name, c);
    c.refs++;
    return Promise.resolve({
      execAsync: (sql: string) => {
        if (sql.startsWith("PRAGMA key")) keys.push(sql);
        else c.db.exec(sql);
        return Promise.resolve();
      },
      getFirstAsync: (sql: string, params: never[] = []) =>
        Promise.resolve(
          sql === "PRAGMA cipher_version"
            ? cipher && { cipher_version: cipher }
            : (c.db.prepare(sql).get(...params) ?? null),
        ),
      getAllAsync: (sql: string, params: never[] = []) =>
        Promise.resolve(c.db.prepare(sql).all(...params)),
      runAsync: (sql: string, params: never[] = []) =>
        Promise.resolve({
          changes: Number(c.db.prepare(sql).run(...params).changes),
        }),
      closeAsync: () => {
        if (--c.refs === 0) {
          c.db.close();
          connections.delete(name);
        }
        return Promise.resolve();
      },
    });
  },
  deleteDatabaseAsync: (name: string) =>
    connections.has(name)
      ? Promise.reject(new Error(`database is open: ${name}`))
      : Promise.resolve(),
}));
const store = new Map<string, string>();
vi.mock("expo-secure-store", () => ({
  getItemAsync: (k: string) => Promise.resolve(store.get(k) ?? null),
  setItemAsync: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
  deleteItemAsync: (k: string) => Promise.resolve(void store.delete(k)),
}));
vi.mock("expo-crypto", () => ({
  getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
}));

const { openDb, wipeDb } = await import("./expo");
const { getMeta, setMeta } = await import("./schema");
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("the phone's database", () => {
  it("is opened with a random 256-bit key that is made once and kept in SecureStore", async () => {
    await openDb();
    const key = store.get("omari_db_key");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(keys.at(-1)).toBe(`PRAGMA key = "x'${String(key)}'"`);
    await wipeDb();
    expect(store.has("omari_db_key")).toBe(false);
  });

  it("refuses to open when the build has no SQLCipher", async () => {
    cipher = null;
    await expect(openDb()).rejects.toThrow(/SQLCipher/);
    cipher = "4.6.1";
    await expect(openDb()).resolves.toBeDefined();
    await wipeDb();
  });

  it("a second open, as after a Fast Refresh, shares the transaction queue", async () => {
    const before = await openDb();
    const after = await openDb();
    await Promise.all([
      before.tx(async () => {
        await setMeta(before, "a", "1");
        await tick();
      }),
      after.tx(async () => {
        await setMeta(after, "b", "1");
        await tick();
      }),
    ]);
    expect(await getMeta(after, "a")).toBe("1");
    expect(await getMeta(after, "b")).toBe("1");
    await wipeDb();
  });

  it("a failed transaction rolls back and the next one still runs", async () => {
    const db = await openDb();
    await expect(
      db.tx(async () => {
        await setMeta(db, "lost", "1");
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    await db.tx(() => setMeta(db, "kept", "1"));
    expect(await getMeta(db, "lost")).toBeNull();
    expect(await getMeta(db, "kept")).toBe("1");
    await wipeDb();
  });

  it("the wipe really deletes what was stored", async () => {
    const db = await openDb();
    await setMeta(db, "kept", "1");
    await wipeDb();
    expect(await getMeta(await openDb(), "kept")).toBeNull();
    await wipeDb();
  });
});
