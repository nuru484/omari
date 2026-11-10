import { describe, expect, it } from "vitest";

import { testDb } from "../../../test/node-db";
import { getMeta, migrate, MIGRATIONS, setMeta } from "./schema";

describe("migrations", () => {
  it("run once each, in order, and record how far they got", async () => {
    const db = await testDb();
    const version = await db.get<{ user_version: number }>(
      "PRAGMA user_version",
    );
    expect(version?.user_version).toBe(MIGRATIONS.length);
    // A second start changes nothing and does not fail on CREATE TABLE.
    await migrate(db);
  });

  it("an app update adds only the migrations it has not run", async () => {
    const db = await testDb();
    await setMeta(db, "kept", "1");
    await migrate(db, [...MIGRATIONS, "CREATE TABLE later (id TEXT)"]);
    expect(await getMeta(db, "kept")).toBe("1");
    await db.run("INSERT INTO later (id) VALUES ('a')");
  });

  it("a migration that fails leaves the version where it was", async () => {
    const db = await testDb();
    const broken = [...MIGRATIONS, "CREATE TABLE half (id TEXT); NOT SQL"];
    await expect(migrate(db, broken)).rejects.toThrow();
    const version = await db.get<{ user_version: number }>(
      "PRAGMA user_version",
    );
    expect(version?.user_version).toBe(MIGRATIONS.length);
    expect(
      await db.get("SELECT name FROM sqlite_master WHERE name = 'half'"),
    ).toBeUndefined();
  });
});

describe("meta", () => {
  it("keeps the latest value for a key", async () => {
    const db = await testDb();
    expect(await getMeta(db, "k")).toBeNull();
    await setMeta(db, "k", "1");
    await setMeta(db, "k", "2");
    expect(await getMeta(db, "k")).toBe("2");
  });
});
