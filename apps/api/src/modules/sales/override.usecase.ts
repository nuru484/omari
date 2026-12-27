import {
  AppError,
  localPhone,
  newId,
  type OverrideGiven,
  pinMaterial,
} from "@omari/core";
import { createHash, timingSafeEqual } from "node:crypto";

import type { DeviceContext } from "../devices";

import { writeAudit } from "../../platform/audit";
import { ACCESS, permissionsIn } from "../../platform/authz";
import { withTenant } from "../../platform/db";
import { sellerOf } from "./seller";

/** How long an approval waits for its sale. */
const GOOD_FOR_MS = 10 * 60_000;
/** Wrong PINs a phone may send in a quarter of an hour before it must wait. */
const MAX_WRONG = 5;
const WINDOW_MS = 15 * 60_000;

const matches = (verifier: string, salt: string, pin: string): boolean => {
  const tried = createHash("sha256").update(pinMaterial(salt, pin)).digest();
  const held = Buffer.from(verifier, "hex");
  return held.length === tried.length && timingSafeEqual(held, tried);
};

/**
 * A manager approves, by their own PIN typed on the seller's phone, what
 * the seller may not do alone (design 6.4). The phone does not hold a
 * manager's PIN check, so this needs the network; offline, the sale goes
 * through flagged instead. The approval is for the seller it was given to,
 * for one sale, for ten minutes.
 *
 * A PIN is six digits, so guessing is cut off: five wrong tries from a
 * phone in a quarter of an hour and it must wait. Each wrong try is in the
 * audit trail, which is also what counts them.
 */
export async function giveOverride(
  device: DeviceContext,
  input: { pin: string; staffId?: string | undefined },
): Promise<OverrideGiven> {
  const { branchId, businessId, deviceId } = device;
  const given = await withTenant(businessId, async (tx) => {
    // A phone's tries wait for one another, so each is counted by the next
    // however many are sent at once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${deviceId}, 2))`;
    const seller = await sellerOf(tx, device, input.staffId, "sale.create");
    const wrong = await tx.auditEvent.count({
      where: {
        action: "sale.override_refused",
        businessId,
        deviceId,
        occurredAt: { gt: new Date(Date.now() - WINDOW_MS) },
      },
    });
    if (wrong >= MAX_WRONG)
      throw new AppError("RATE_LIMITED", "too many wrong manager PINs");
    const managers = await tx.membership.findMany({
      select: {
        id: true,
        name: true,
        person: { select: { phone: true } },
        personId: true,
        pinSalt: true,
        pinVerifier: true,
        ...ACCESS,
      },
      take: 100,
      where: {
        businessId,
        OR: [
          { allBranches: true },
          { role: "OWNER" },
          { branches: { some: { branchId } } },
        ],
        pinVerifier: { not: null },
        status: "ACTIVE",
      },
    });
    const manager = managers.find(
      (member) =>
        permissionsIn(member).includes("sale.approve_override") &&
        member.pinSalt !== null &&
        member.pinVerifier !== null &&
        matches(member.pinVerifier, member.pinSalt, input.pin),
    );
    if (!manager) {
      // Nothing is thrown in here: that would undo the entry that counts.
      await writeAudit(tx, {
        action: "sale.override_refused",
        actor: { id: seller.personId, type: "PERSON" },
        deviceId,
        realm: "APP",
        resource: { id: deviceId, type: "device" },
      });
      return null;
    }
    const overrideId = newId();
    await tx.saleOverride.create({
      data: {
        approvedBy: manager.id,
        branchId,
        businessId,
        expiresAt: new Date(Date.now() + GOOD_FOR_MS),
        givenTo: seller.membershipId,
        id: overrideId,
      },
    });
    await writeAudit(tx, {
      action: "sale.override_given",
      actor: { id: manager.personId, type: "PERSON" },
      after: { givenTo: seller.membershipId },
      deviceId,
      realm: "APP",
      resource: { id: overrideId, type: "sale_override" },
    });
    return {
      by: manager.name ?? localPhone(manager.person.phone),
      overrideId,
    };
  });
  if (given) return given;
  throw new AppError("FORBIDDEN", "no manager here has that PIN");
}
