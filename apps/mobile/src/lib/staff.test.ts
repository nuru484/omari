/// <reference types="node" />
import { pinMaterial, type StaffOnPhone } from "@omari/core";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import { queuedOps, recordCashSale } from "./sales";
import {
  activeStaff,
  listLocalStaff,
  readMe,
  saveStaff,
  setBiometrics,
  type Sha256,
  unlockWithoutPin,
  unlockWithPin,
  usesBiometrics,
} from "./staff";

const sha256: Sha256 = (text) =>
  Promise.resolve(createHash("sha256").update(text).digest("hex"));

const AMA = "01900000-0000-7000-8000-00000000000a";
const KOFI = "01900000-0000-7000-8000-00000000000b";
const MILO = "01900000-0000-7000-8000-000000000001";

function member(
  id: string,
  name: string,
  pin: string,
  role: StaffOnPhone["role"] = "CASHIER",
): StaffOnPhone {
  const pinSalt = id.slice(-12).padStart(32, "0");
  return {
    id,
    name,
    pinSalt,
    pinVerifier: createHash("sha256")
      .update(pinMaterial(pinSalt, pin))
      .digest("hex"),
    role,
  };
}

async function phone() {
  const db = await testDb();
  await saveStaff(db, AMA, [
    member(AMA, "Ama", "482915", "OWNER"),
    member(KOFI, "Kofi", "719203"),
  ]);
  return db;
}

describe("the staff on a phone", () => {
  it("are listed by name, with the signed-in member remembered", async () => {
    const db = await phone();

    expect(await listLocalStaff(db)).toEqual([
      { id: AMA, locked: false, name: "Ama", role: "OWNER" },
      { id: KOFI, locked: false, name: "Kofi", role: "CASHIER" },
    ]);
    expect(await readMe(db)).toBe(AMA);
    expect(await activeStaff(db)).toBeNull();
  });

  it("switch with their own PIN and no network, and nobody else's", async () => {
    const db = await phone();

    expect(await unlockWithPin(db, KOFI, "482915", sha256)).toBe("WRONG");
    expect(await activeStaff(db)).toBeNull();
    expect(await unlockWithPin(db, KOFI, "719203", sha256)).toBe("OK");

    expect((await activeStaff(db))?.name).toBe("Kofi");
    expect(await unlockWithPin(db, AMA, "482915", sha256)).toBe("OK");
    expect((await activeStaff(db))?.name).toBe("Ama");
  });

  it("lock a member on the fifth wrong PIN in a row, even against the right one", async () => {
    const db = await phone();

    for (let tries = 1; tries <= 4; tries++)
      expect(await unlockWithPin(db, KOFI, "000000", sha256)).toBe("WRONG");
    expect(await unlockWithPin(db, KOFI, "000000", sha256)).toBe("LOCKED");

    expect(await unlockWithPin(db, KOFI, "719203", sha256)).toBe("LOCKED");
    expect(await listLocalStaff(db)).toContainEqual({
      id: KOFI,
      locked: true,
      name: "Kofi",
      role: "CASHIER",
    });
    // Someone else on the phone is not held back by it.
    expect(await unlockWithPin(db, AMA, "482915", sha256)).toBe("OK");
  });

  it("forgive wrong tries once the right PIN is given", async () => {
    const db = await phone();
    for (let tries = 0; tries < 4; tries++)
      await unlockWithPin(db, KOFI, "000000", sha256);

    expect(await unlockWithPin(db, KOFI, "719203", sha256)).toBe("OK");

    for (let tries = 0; tries < 4; tries++)
      expect(await unlockWithPin(db, KOFI, "000000", sha256)).toBe("WRONG");
  });

  it("stay locked through a sync, and unlock when their PIN has been changed", async () => {
    const db = await phone();
    for (let tries = 0; tries < 5; tries++)
      await unlockWithPin(db, KOFI, "000000", sha256);
    const ama = member(AMA, "Ama", "482915", "OWNER");

    await saveStaff(db, AMA, [ama, member(KOFI, "Kofi", "719203")]);
    expect(await unlockWithPin(db, KOFI, "719203", sha256)).toBe("LOCKED");

    await saveStaff(db, AMA, [ama, member(KOFI, "Kofi", "305718")]);

    expect(await unlockWithPin(db, KOFI, "305718", sha256)).toBe("OK");
  });

  it("drop someone the server no longer sends, and they stop being the active member", async () => {
    const db = await phone();
    await unlockWithPin(db, KOFI, "719203", sha256);

    await saveStaff(db, AMA, [member(AMA, "Ama", "482915", "OWNER")]);

    expect((await listLocalStaff(db)).map((staff) => staff.name)).toEqual([
      "Ama",
    ]);
    expect(await activeStaff(db)).toBeNull();
    expect(await unlockWithPin(db, KOFI, "719203", sha256)).toBe("LOCKED");
  });

  it("remember who chose to unlock by fingerprint on this phone", async () => {
    const db = await phone();
    expect(await usesBiometrics(db, KOFI)).toBe(false);

    await setBiometrics(db, KOFI, true);
    await unlockWithoutPin(db, KOFI);

    expect(await usesBiometrics(db, KOFI)).toBe(true);
    expect(await usesBiometrics(db, AMA)).toBe(false);
    expect((await activeStaff(db))?.name).toBe("Kofi");
  });
});

describe("a sale and who made it", () => {
  const basket = [{ quantity: "1000", variantId: MILO }];
  const withMilo = async () => {
    const db = await phone();
    await db.run(
      "INSERT INTO variants (id, name, price, on_hand) VALUES (?, 'Milo 400g', '4500', '20000')",
      [MILO],
    );
    return db;
  };

  it("names whoever is active on the phone", async () => {
    const db = await withMilo();
    await unlockWithPin(db, KOFI, "719203", sha256);

    await recordCashSale(db, "K7", basket);

    const [op] = await queuedOps(db);
    expect((op?.payload as { staffId?: string }).staffId).toBe(KOFI);
  });

  it("names nobody before anyone has unlocked the phone", async () => {
    const db = await withMilo();

    await recordCashSale(db, "K7", basket);

    const [op] = await queuedOps(db);
    expect(op?.payload).not.toHaveProperty("staffId");
  });
});
