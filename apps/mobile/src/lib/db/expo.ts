import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";

import type { Db, Param } from "./db";
import { migrate } from "./schema";

const DB_NAME = "omari.db";
const KEY_ITEM = "omari_db_key";

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The SQLCipher key is 32 random bytes kept in the Android Keystore or iOS
 * Keychain through SecureStore. It is not derived from the PIN, so sync can
 * open the database while the PIN screen is up; the PIN gates the screens.
 */
async function databaseKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_ITEM);
  if (existing) return existing;
  const key = hex(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(KEY_ITEM, key);
  return key;
}

interface Opened {
  db: Db;
  raw: SQLite.SQLiteDatabase;
}

// expo-sqlite hands every open of this file the same native connection and
// keeps it through a Fast Refresh. A second wrapper would bring a second
// transaction queue onto it: "cannot start a transaction within a transaction".
const shared = globalThis as { omariDb?: Promise<Opened> | undefined };

export function openDb(): Promise<Db> {
  shared.omariDb ??= open().catch((error: unknown) => {
    shared.omariDb = undefined;
    throw error;
  });
  return shared.omariDb.then((opened) => opened.db);
}

async function open(): Promise<Opened> {
  const raw = await SQLite.openDatabaseAsync(DB_NAME);
  try {
    return { db: await prepare(raw), raw };
  } catch (error) {
    // A connection left open could not be deleted by a later wipe.
    await raw.closeAsync().catch(() => undefined);
    throw error;
  }
}

async function prepare(raw: SQLite.SQLiteDatabase): Promise<Db> {
  // The raw-key form skips SQLCipher's passphrase KDF; the key is already random.
  await raw.execAsync(`PRAGMA key = "x'${await databaseKey()}'"`);
  const cipher = await raw.getFirstAsync<{ cipher_version: string }>(
    "PRAGMA cipher_version",
  );
  if (!cipher?.cipher_version)
    throw new Error(
      "SQLCipher is not in this build; refusing to store sales unencrypted",
    );
  await raw.execAsync("PRAGMA journal_mode = WAL");

  // Transactions are serialised against each other on the one connection.
  let queue: Promise<unknown> = Promise.resolve();
  const db: Db = {
    async exec(sql) {
      await raw.execAsync(sql);
    },
    async run(sql, params: Param[] = []) {
      const result = await raw.runAsync(sql, params);
      return { changes: result.changes };
    },
    all<T>(sql: string, params: Param[] = []) {
      return raw.getAllAsync<T>(sql, params);
    },
    async get<T>(sql: string, params: Param[] = []) {
      return (await raw.getFirstAsync<T>(sql, params)) ?? undefined;
    },
    tx<T>(fn: () => Promise<T>): Promise<T> {
      const run = queue.then(async () => {
        await raw.execAsync("BEGIN IMMEDIATE");
        try {
          const result = await fn();
          await raw.execAsync("COMMIT");
          return result;
        } catch (error) {
          await raw.execAsync("ROLLBACK");
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  await migrate(db);
  return db;
}

/** The SQLCipher version in this build, for the phone checks screen. */
export async function cipherVersion(): Promise<string | null> {
  await openDb();
  const opened = await shared.omariDb;
  const row = await opened?.raw.getFirstAsync<{ cipher_version: string }>(
    "PRAGMA cipher_version",
  );
  return row?.cipher_version ?? null;
}

/** Removes the local store and its key. What was synced is on the server. */
export async function wipeDb(): Promise<void> {
  const opened = await shared.omariDb?.catch(() => undefined);
  shared.omariDb = undefined;
  // expo-sqlite refuses to delete an open database.
  await opened?.raw.closeAsync().catch(() => undefined);
  await SQLite.deleteDatabaseAsync(DB_NAME).catch(() => undefined);
  await SecureStore.deleteItemAsync(KEY_ITEM);
}
