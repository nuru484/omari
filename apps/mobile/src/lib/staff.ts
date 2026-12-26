import {
  type MemberRole,
  type Permission,
  PIN_MAX_TRIES,
  pinMaterial,
  type StaffOnPhone,
  usualAccess,
} from "@omari/core";

import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";

/** The meta key holding the membership id of whoever sells on this phone. */
export const ACTIVE_STAFF = "active_staff";

export interface LocalStaff {
  id: string;
  name: string;
  permissions: Permission[];
  role: MemberRole;
}

/** SHA-256 of a text, as lowercase hex: the phone's native digest, or Node's in tests. */
export type Sha256 = (text: string) => Promise<string>;

/**
 * Keeps the branch's staff as the server just sent them, so a sale on this
 * phone can name who made it, and makes the person signed in its seller.
 * Only their own PIN is kept, to open the phone with; wrong tries are
 * forgotten when it changes.
 */
export async function saveStaff(
  db: Db,
  me: string,
  staff: readonly StaffOnPhone[],
): Promise<void> {
  const kept = new Set(staff.map((member) => member.id));
  const held = await db.all<{ id: string }>("SELECT id FROM staff");
  for (const { id } of held)
    if (!kept.has(id)) await db.run("DELETE FROM staff WHERE id = ?", [id]);
  for (const member of staff) {
    const mine = member.id === me;
    await db.run(
      `INSERT INTO staff (id, name, role, permissions, pin_salt, pin_verifier) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, role = excluded.role,
         permissions = excluded.permissions,
         failures = CASE WHEN staff.pin_verifier = excluded.pin_verifier THEN staff.failures ELSE 0 END,
         pin_salt = excluded.pin_salt, pin_verifier = excluded.pin_verifier`,
      [
        member.id,
        member.name,
        member.role,
        JSON.stringify(member.permissions),
        mine ? member.pinSalt : "",
        mine ? member.pinVerifier : "",
      ],
    );
  }
  await setMeta(db, ACTIVE_STAFF, me);
}

/** Whoever sells on this phone: the person signed in, once it has synced. */
export async function activeStaff(db: Db): Promise<LocalStaff | null> {
  const id = await getMeta(db, ACTIVE_STAFF);
  if (!id) return null;
  const row = await db.get<
    { permissions: null | string } & Omit<LocalStaff, "permissions">
  >("SELECT id, name, role, permissions FROM staff WHERE id = ?", [id]);
  if (!row) return null;
  return {
    ...row,
    permissions: row.permissions
      ? (JSON.parse(row.permissions) as Permission[])
      : usualAccess(row.role),
  };
}

interface OwnLock {
  failures: number;
  id: string;
  pin_salt: string;
  pin_verifier: string;
}
const ownLock = async (db: Db): Promise<OwnLock | undefined> =>
  db.get<OwnLock>(
    "SELECT id, failures, pin_salt, pin_verifier FROM staff WHERE id = ?",
    [(await getMeta(db, ACTIVE_STAFF)) ?? ""],
  );

/** Whether this phone holds the signed-in person's PIN, and so can be locked. */
export const hasLock = async (db: Db): Promise<boolean> =>
  Boolean((await ownLock(db))?.pin_verifier);

/** Too many wrong PINs in a row: only a new PIN, or signing in again, opens it. */
export const isLockedOut = async (db: Db): Promise<boolean> =>
  ((await ownLock(db))?.failures ?? 0) >= PIN_MAX_TRIES;

export type PinVerdict = "LOCKED" | "OK" | "WRONG";

/**
 * Checks the signed-in person's PIN with no network (design 6.2). The
 * fifth wrong one in a row locks them out: after that even the right PIN is
 * refused until they choose a new one, which arrives with the next sync.
 */
export async function tryPin(
  db: Db,
  pin: string,
  sha256: Sha256,
): Promise<PinVerdict> {
  const own = await ownLock(db);
  if (!own || own.failures >= PIN_MAX_TRIES) return "LOCKED";
  const right =
    (await sha256(pinMaterial(own.pin_salt, pin))) === own.pin_verifier;
  await db.run("UPDATE staff SET failures = ? WHERE id = ?", [
    right ? 0 : own.failures + 1,
    own.id,
  ]);
  return right ? "OK" : own.failures + 1 >= PIN_MAX_TRIES ? "LOCKED" : "WRONG";
}

const BIOMETRICS = "biometric";
/** Whether they chose to open this phone by fingerprint or face. */
export async function usesBiometrics(db: Db): Promise<boolean> {
  const who = await getMeta(db, BIOMETRICS);
  return Boolean(who) && who === (await getMeta(db, ACTIVE_STAFF));
}
export const setBiometrics = async (db: Db, on: boolean): Promise<void> =>
  setMeta(db, BIOMETRICS, on ? ((await getMeta(db, ACTIVE_STAFF)) ?? "") : "");
