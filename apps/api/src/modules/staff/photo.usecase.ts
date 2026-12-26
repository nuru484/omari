import { AppError, newToken } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { pictureUrl } from "../../platform/brand";
import type { Tx } from "../../platform/db";
import { FACE_SIDE, keptPicture } from "../../platform/picture";
import { scan } from "../../platform/scanner";
import { putPublic } from "../../platform/storage";
import { readMember, requireManageable, type Session } from "./staff.usecase";

/*
 * A member's photo in a business. An Owner or a Manager sets their own;
 * everyone else's is set by whoever manages them, because it is how the
 * business knows who is who.
 */

/** Whose photo: the member named, or the one asking. */
type Whose = null | string;

function change<T>(
  session: Session,
  businessId: string,
  whose: Whose,
  work: (tx: Tx, actor: Actor, membershipId: string) => Promise<T>,
): Promise<T> {
  return withActor(
    session,
    businessId,
    whose === null ? "profile.edit" : "staff.manage",
    async (tx, actor) => {
      if (whose === null || whose === actor.membershipId)
        return work(tx, actor, actor.membershipId);
      requireTrading(actor);
      requireManageable(actor, await readMember(tx, businessId, whose));
      return work(tx, actor, whose);
    },
  );
}

async function set(
  tx: Tx,
  actor: Actor,
  id: string,
  photoKey: null | string,
): Promise<{ photoUrl: null | string }> {
  const { businessId } = actor;
  await tx.membership.update({
    data: { photoKey, updatedAt: new Date() },
    where: { businessId_id: { businessId, id } },
  });
  await writeAudit(tx, {
    action: photoKey ? "staff.photo_set" : "staff.photo_removed",
    actor: { id: actor.personId, type: "PERSON" },
    realm: actor.via,
    resource: { id, type: "membership" },
  });
  return { photoUrl: pictureUrl(photoKey) };
}

export async function setPhoto(
  session: Session,
  businessId: string,
  whose: Whose,
  bytes: Buffer,
): Promise<{ photoUrl: null | string }> {
  // Before anything is stored: the sender may change this person's photo.
  await change(session, businessId, whose, () => Promise.resolve());
  if ((await scan(bytes)) === "INFECTED")
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  const key = `${businessId}/${newToken()}.webp`;
  await putPublic(key, await keptPicture(bytes, FACE_SIDE));
  return change(session, businessId, whose, (tx, actor, id) =>
    set(tx, actor, id, key),
  );
}

export const removePhoto = (
  session: Session,
  businessId: string,
  whose: Whose,
): Promise<{ photoUrl: null | string }> =>
  change(session, businessId, whose, (tx, actor, id) =>
    set(tx, actor, id, null),
  );
