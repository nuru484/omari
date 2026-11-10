import { AppError, canManageRole, pinMaterial } from "@omari/core";
import { createHash, randomBytes } from "node:crypto";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";
import { readMember, type Session, withinBranches } from "./staff.usecase";

/**
 * Sets the signed-in member's own PIN for switching staff on a shared phone
 * (design 6.2). The server keeps a random salt and SHA-256 of salt and PIN,
 * and the branch's phones hold a copy in their encrypted store to check it
 * with no network.
 *
 * A six-digit PIN cannot be made slow enough to guess to matter: a million
 * tries breaks any hash a phone can afford, so whoever holds a verifier
 * holds the PIN. What protects it is who is given it: a phone receives only
 * the verifiers of people at or below the member signed in on it (see sync
 * pull), kept in its encrypted store, with a five-try lockout on screen.
 * The PIN only switches who is active on a phone that is already
 * registered; it signs nobody in.
 *
 * A first PIN is free to choose. Replacing one needs a fresh code texted to
 * the member's own number: on a shared phone the session belongs to whoever
 * signed in, and a colleague who took the phone over by their own PIN must
 * not be able to give the signed-in member a new one and become them.
 */
export const setMyPin = (
  session: { steppedUp: boolean } & Session,
  businessId: string,
  pin: string,
): Promise<void> =>
  withActor(session, businessId, "business.view", async (tx, actor) => {
    const current = await tx.membership.findUniqueOrThrow({
      select: { pinVerifier: true },
      where: { businessId_id: { businessId, id: actor.membershipId } },
    });
    if (current.pinVerifier !== null && !session.steppedUp)
      throw new AppError("STEP_UP_REQUIRED");
    const pinSalt = randomBytes(16).toString("hex");
    await tx.membership.update({
      data: {
        pinSalt,
        pinVerifier: createHash("sha256")
          .update(pinMaterial(pinSalt, pin))
          .digest("hex"),
        updatedAt: new Date(),
        version: { increment: 1 },
      },
      where: { businessId_id: { businessId, id: actor.membershipId } },
    });
    await writeAudit(tx, {
      action: "staff.pin_set",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: actor.membershipId, type: "membership" },
    });
  });

/**
 * Clears a member's forgotten PIN, so they set a new one signed in as
 * themselves. Until they do, they cannot be switched to on any phone.
 */
export const resetPin = (
  session: Session,
  businessId: string,
  membershipId: string,
): Promise<void> =>
  withActor(session, businessId, "staff.manage", async (tx, actor) => {
    const target = await readMember(tx, businessId, membershipId);
    // An Owner resets anyone's; a Manager only those they manage, within
    // the branches they themselves work in.
    if (
      actor.role !== "OWNER" &&
      (!canManageRole(actor.role, target.role) ||
        !withinBranches(actor, target))
    )
      throw new AppError("FORBIDDEN", `cannot reset a ${target.role}'s PIN`);
    await tx.membership.update({
      data: {
        pinSalt: null,
        pinVerifier: null,
        updatedAt: new Date(),
        version: { increment: 1 },
      },
      where: { businessId_id: { businessId, id: membershipId } },
    });
    await writeAudit(tx, {
      action: "staff.pin_reset",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: membershipId, type: "membership" },
    });
  });
