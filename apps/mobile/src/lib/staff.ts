import {
  type MemberRole,
  PIN_MAX_TRIES,
  pinMaterial,
  type StaffOnPhone,
} from "@omari/core";

import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";

/** The meta key holding the membership id of whoever is active on this phone. */
export const ACTIVE_STAFF = "active_staff";
const ME = "me";

/** SHA-256 of a text, as lowercase hex: the phone's native digest, or Node's in tests. */
export type Sha256 = (text: string) => Promise<string>;

export interface LocalStaff {
  id: string;
  /** Five wrong PINs in a row on this phone: locked until their PIN changes. */
  locked: boolean;
  name: string;
  role: MemberRole;
}

/**
 * Replaces the branch's staff with what the server just sent. Someone no
 * longer sent can no longer be switched to. A wrong-try count is kept
 * across syncs, and cleared when the PIN it was counted against changes,
 * which is how a reset by a manager unlocks someone.
 */
export async function saveStaff(
  db: Db,
  me: string,
  staff: readonly StaffOnPhone[],
): Promise<void> {
  await setMeta(db, ME, me);
  const kept = new Set(staff.map((member) => member.id));
  const held = await db.all<{ id: string }>("SELECT id FROM staff");
  for (const { id } of held)
    if (!kept.has(id)) await db.run("DELETE FROM staff WHERE id = ?", [id]);
  for (const member of staff)
    await db.run(
      `INSERT INTO staff (id, name, role, pin_salt, pin_verifier) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, role = excluded.role,
         failures = CASE WHEN staff.pin_verifier = excluded.pin_verifier THEN staff.failures ELSE 0 END,
         pin_salt = excluded.pin_salt, pin_verifier = excluded.pin_verifier`,
      [member.id, member.name, member.role, member.pinSalt, member.pinVerifier],
    );
  // Whoever was active but is no longer on this phone is active no more.
  const active = await getMeta(db, ACTIVE_STAFF);
  if (active && !kept.has(active)) await setMeta(db, ACTIVE_STAFF, "");
}

/** The people who can be switched to on this phone, by name. */
export async function listLocalStaff(db: Db): Promise<LocalStaff[]> {
  const rows = await db.all<{
    failures: number;
    id: string;
    name: string;
    role: MemberRole;
  }>("SELECT id, name, role, failures FROM staff ORDER BY name, id");
  return rows.map((row) => ({
    id: row.id,
    locked: row.failures >= PIN_MAX_TRIES,
    name: row.name,
    role: row.role,
  }));
}

/** The membership of the person signed in on this phone, once it has synced. */
export const readMe = (db: Db): Promise<null | string> => getMeta(db, ME);

/** Whoever is active on this phone, if they are still among its staff. */
export async function activeStaff(db: Db): Promise<LocalStaff | null> {
  const id = await getMeta(db, ACTIVE_STAFF);
  if (!id) return null;
  return (await listLocalStaff(db)).find((member) => member.id === id) ?? null;
}

export type PinVerdict = "LOCKED" | "OK" | "WRONG";

/**
 * Checks a PIN against a member's verifier, with no network (design 6.2).
 * A right PIN makes them the active member and clears their wrong tries.
 * The fifth wrong PIN in a row locks them on this phone: after that even
 * the right PIN is refused, until a manager resets it and they choose a new
 * one, which arrives with the next sync.
 */
export async function unlockWithPin(
  db: Db,
  staffId: string,
  pin: string,
  sha256: Sha256,
): Promise<PinVerdict> {
  const member = await db.get<{
    failures: number;
    pin_salt: string;
    pin_verifier: string;
  }>("SELECT failures, pin_salt, pin_verifier FROM staff WHERE id = ?", [
    staffId,
  ]);
  if (!member || member.failures >= PIN_MAX_TRIES) return "LOCKED";
  const digest = await sha256(pinMaterial(member.pin_salt, pin));
  if (digest !== member.pin_verifier) {
    await db.run("UPDATE staff SET failures = failures + 1 WHERE id = ?", [
      staffId,
    ]);
    return member.failures + 1 >= PIN_MAX_TRIES ? "LOCKED" : "WRONG";
  }
  await db.tx(async () => {
    await db.run("UPDATE staff SET failures = 0 WHERE id = ?", [staffId]);
    await setMeta(db, ACTIVE_STAFF, staffId);
  });
  return "OK";
}

/**
 * Makes a member active without their PIN: only after the phone itself has
 * recognised them by fingerprint or face, for a member who chose that here.
 */
export async function unlockWithoutPin(db: Db, staffId: string): Promise<void> {
  await setMeta(db, ACTIVE_STAFF, staffId);
}

const biometricKey = (staffId: string) => `biometric:${staffId}`;

/** Whether a member chose to unlock this phone by fingerprint or face. */
export const usesBiometrics = async (
  db: Db,
  staffId: string,
): Promise<boolean> => (await getMeta(db, biometricKey(staffId))) === "1";

export const setBiometrics = (
  db: Db,
  staffId: string,
  on: boolean,
): Promise<void> => setMeta(db, biometricKey(staffId), on ? "1" : "");
