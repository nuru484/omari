/// <reference types="node" />
import { pinMaterial, type StaffOnPhone, usualAccess } from "@omari/core";
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import { queuedOps, recordCashSale } from "./sales";
import { readCounter } from "./counter";
import {
  activeStaff,
  hasLock,
  isLockedOut,
  saveStaff,
  setBiometrics,
  type Sha256,
  tryPin,
  usesBiometrics,
} from "./staff";

const AMA = "01900000-0000-7000-8000-00000000000a";
const KOFI = "01900000-0000-7000-8000-00000000000b";
const MILO = "01900000-0000-7000-8000-000000000001";

const member = (
  id: string,
  name: string,
  role: StaffOnPhone["role"] = "CASHIER",
): StaffOnPhone => ({
  id,
  name,
  permissions: usualAccess(role),
  pinSalt: "s",
  pinVerifier: "v",
  role,
});

describe("who sells on a phone", () => {
  it("offers credit only to someone the owner lets give it", async () => {
    const db = await testDb();
    const kofi = member(KOFI, "Kofi");
    await saveStaff(db, KOFI, [kofi]);
    expect((await readCounter(db)).mayCredit).toBe(true);
    await saveStaff(db, KOFI, [
      {
        ...kofi,
        permissions: kofi.permissions.filter((one) => one !== "credit.give"),
      },
    ]);
    expect((await readCounter(db)).mayCredit).toBe(false);
  });

  it("is whoever is signed in on it, and only their own PIN is kept", async () => {
    const db = await testDb();
    expect(await activeStaff(db)).toBeNull();

    await saveStaff(db, KOFI, [
      member(AMA, "Ama", "OWNER"),
      member(KOFI, "Kofi"),
    ]);

    expect(await activeStaff(db)).toEqual({
      id: KOFI,
      name: "Kofi",
      permissions: usualAccess("CASHIER"),
      role: "CASHIER",
    });
    expect(
      await db.all("SELECT id, pin_verifier FROM staff ORDER BY id"),
    ).toEqual([
      { id: AMA, pin_verifier: "" },
      { id: KOFI, pin_verifier: "v" },
    ]);
  });

  it("follows the person signed in, a new name, and someone who left", async () => {
    const db = await testDb();
    await saveStaff(db, KOFI, [
      member(AMA, "Ama", "OWNER"),
      member(KOFI, "Kofi"),
    ]);
    await saveStaff(db, AMA, [member(AMA, "Ama Mensah", "OWNER")]);
    expect((await activeStaff(db))?.name).toBe("Ama Mensah");
    expect(await db.all("SELECT id FROM staff")).toHaveLength(1);
  });

  it("is named on every sale the phone makes", async () => {
    const db = await testDb();
    await saveStaff(db, KOFI, [member(KOFI, "Kofi")]);
    await db.run(
      "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000')",
      [MILO],
    );
    await recordCashSale(db, "K7", [{ quantity: "1000", variantId: MILO }]);
    const [op] = await queuedOps(db);
    expect((op?.payload as { staffId?: string }).staffId).toBe(KOFI);
  });
});

describe("the lock on a phone", () => {
  const sha256: Sha256 = (text) =>
    Promise.resolve(createHash("sha256").update(text).digest("hex"));
  const locked = async (pin: string) => ({
    ...member(KOFI, "Kofi"),
    pinVerifier: await sha256(pinMaterial("s", pin)),
  });

  it("opens with its person's own PIN and no network, and locks out on the fifth wrong one until the PIN changes", async () => {
    const db = await testDb();
    expect(await hasLock(db)).toBe(false);
    await saveStaff(db, KOFI, [await locked("719203")]);
    expect(await hasLock(db)).toBe(true);
    expect(await tryPin(db, "719203", sha256)).toBe("OK");

    for (let tries = 0; tries < 4; tries++)
      expect(await tryPin(db, "000000", sha256)).toBe("WRONG");
    expect(await tryPin(db, "000000", sha256)).toBe("LOCKED");
    // Not even the right one now, nor after a sync that changes nothing.
    await saveStaff(db, KOFI, [await locked("719203")]);
    expect(await tryPin(db, "719203", sha256)).toBe("LOCKED");
    expect(await isLockedOut(db)).toBe(true);

    await saveStaff(db, KOFI, [await locked("305718")]);
    expect(await tryPin(db, "305718", sha256)).toBe("OK");
  });

  it("remembers a fingerprint for the person who chose it, and nobody after them", async () => {
    const db = await testDb();
    expect(await usesBiometrics(db)).toBe(false);
    await saveStaff(db, KOFI, [member(KOFI, "Kofi")]);
    await setBiometrics(db, true);
    expect(await usesBiometrics(db)).toBe(true);
    await saveStaff(db, AMA, [member(AMA, "Ama", "OWNER")]);
    expect(await usesBiometrics(db)).toBe(false);
  });
});
