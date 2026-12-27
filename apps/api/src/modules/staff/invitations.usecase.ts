import {
  AppError,
  canManageRole,
  type InvitationView,
  localPhone,
  type MemberRole,
  newId,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { isUniqueViolation, withPerson, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { sendSms } from "../../platform/sms";
import { requireRoom } from "../plans";
import { requireMayGrant, requireScope, type Session } from "./staff.usecase";
import { appendEvent } from "../../platform/outbox";

const DAY = 24 * 3_600_000;

const ROLE_WORDS: Record<MemberRole, string> = {
  CASHIER: "cashier",
  MANAGER: "manager",
  OWNER: "owner",
  STOCK_KEEPER: "stock keeper",
};

/** A business name short enough for one text message, cut between words. */
export function shortName(name: string, max = 40): string {
  if (name.length <= max) return name;
  const space = name.slice(0, max + 1).lastIndexOf(" ");
  // One long word has nowhere to be cut but at the limit.
  const kept = space > 0 ? name.slice(0, space) : name.slice(0, max);
  return kept.replace(/[\s,.;:&-]+$/, "");
}

/** An offer a member may see and take back: one for the branches they work in, as with staff. */
const within = (
  actor: Actor,
  offer: { allBranches: boolean; branchIds: readonly string[] },
): boolean =>
  actor.branches === "ALL" ||
  (!offer.allBranches &&
    offer.branchIds.every((id) => actor.branches.includes(id)));

const VIEW = {
  allBranches: true,
  branchIds: true,
  businessId: true,
  businessName: true,
  expiresAt: true,
  id: true,
  name: true,
  phone: true,
  role: true,
} as const;

const toView = (row: {
  allBranches: boolean;
  branchIds: string[];
  businessId: string;
  businessName: string;
  expiresAt: Date;
  id: string;
  name: string;
  phone: string;
  role: MemberRole;
}): InvitationView => ({ ...row, expiresAt: row.expiresAt.toISOString() });

/**
 * Offers a role to a phone number and texts it (design 7.3). Whoever signs
 * in with that number may accept: the code texted at sign-up is the proof.
 * One offer is open per number at a time, and none for someone already here.
 */
export async function inviteStaff(
  session: Session,
  businessId: string,
  input: {
    allBranches: boolean;
    branchIds: readonly string[];
    name: string;
    phone: string;
    role: Exclude<MemberRole, "OWNER">;
  },
): Promise<InvitationView> {
  const daysOpen = await setting("invitation.days_open");
  const invitation = await withActor(
    session,
    businessId,
    "staff.manage",
    async (tx, actor) => {
      requireTrading(actor);
      if (!canManageRole(actor.role, input.role))
        throw new AppError("FORBIDDEN", `cannot invite a ${input.role}`);
      await requireMayGrant(tx, actor, input.role);
      const branchIds = await requireScope(tx, actor, input);
      const here = await tx.membership.count({
        where: {
          businessId,
          person: { phone: input.phone },
          status: { not: "REMOVED" },
        },
      });
      if (here > 0) throw new AppError("ALREADY_MEMBER");
      await requireRoom(tx, businessId, "invitation");
      const [business, inviter] = [
        await tx.business.findUniqueOrThrow({
          select: { name: true },
          where: { id: businessId },
        }),
        await tx.membership.findUniqueOrThrow({
          select: { name: true, person: { select: { phone: true } } },
          where: { businessId_id: { businessId, id: actor.membershipId } },
        }),
      ];
      const created = await tx.invitation.create({
        data: {
          allBranches: input.allBranches,
          branchIds,
          businessId,
          businessName: business.name,
          expiresAt: new Date(Date.now() + daysOpen * DAY),
          id: newId(),
          invitedBy: actor.membershipId,
          inviterName: inviter.name ?? localPhone(inviter.person.phone),
          name: input.name,
          phone: input.phone,
          role: input.role,
        },
        select: VIEW,
      });
      await writeAudit(tx, {
        action: "staff.invited",
        actor: { id: actor.personId, type: "PERSON" },
        after: { allBranches: input.allBranches, branchIds, role: input.role },
        realm: actor.via,
        resource: { id: created.id, type: "invitation" },
      });
      return created;
    },
  ).catch((error: unknown) => {
    if (isUniqueViolation(error)) throw new AppError("ALREADY_INVITED");
    throw error;
  });
  await sendSms({
    text: `${shortName(invitation.businessName)} invites you to work with them on Omari as a ${ROLE_WORDS[invitation.role]}. Get the Omari app and sign up with this number.`,
    to: invitation.phone,
  });
  return toView(invitation);
}

/** The offers of a business still open, newest first. */
export const listInvitations = (
  session: Session,
  businessId: string,
): Promise<InvitationView[]> =>
  withActor(session, businessId, "staff.manage", async (tx, actor) =>
    (
      await tx.invitation.findMany({
        orderBy: { createdAt: "desc" },
        select: VIEW,
        take: 100,
        where: { businessId, expiresAt: { gt: new Date() }, status: "PENDING" },
      })
    )
      .filter((offer) => within(actor, offer))
      .map(toView),
  );

export const cancelInvitation = (
  session: Session,
  businessId: string,
  invitationId: string,
): Promise<void> =>
  withActor(session, businessId, "staff.manage", async (tx, actor) => {
    const offer = await tx.invitation.findUnique({
      select: { allBranches: true, branchIds: true },
      where: { businessId_id: { businessId, id: invitationId } },
    });
    if (!offer || !within(actor, offer))
      throw new AppError("NOT_FOUND", "no open offer");
    const cancelled = await tx.invitation.updateMany({
      data: { decidedAt: new Date(), status: "CANCELLED" },
      where: { businessId, id: invitationId, status: "PENDING" },
    });
    if (cancelled.count === 0) throw new AppError("NOT_FOUND", "no open offer");
    await writeAudit(tx, {
      action: "staff.invitation_cancelled",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: invitationId, type: "invitation" },
    });
  });

/** The open offers made to the signed-in person's own number, across businesses. */
export async function myInvitations(
  personId: string,
): Promise<InvitationView[]> {
  const rows = await withPerson(personId, (tx) =>
    tx.invitation.findMany({
      orderBy: { createdAt: "desc" },
      select: VIEW,
      take: 20,
      where: { expiresAt: { gt: new Date() }, status: "PENDING" },
    }),
  );
  return rows.map(toView);
}

/**
 * Takes up an offer: the signed-in person becomes a member with the role
 * and branches offered. The offer must be to their own number, open and
 * unexpired, and it is used once. Someone who left the business before
 * rejoins on their old row, so their past sales still name them.
 */
export function acceptInvitation(
  session: { phone: string } & Session,
  businessId: string,
  invitationId: string,
): Promise<void> {
  const { personId } = session;
  return withTenant(businessId, async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
    const used = await tx.invitation.updateMany({
      data: { decidedAt: new Date(), status: "ACCEPTED" },
      where: {
        businessId,
        expiresAt: { gt: new Date() },
        id: invitationId,
        phone: session.phone,
        status: "PENDING",
      },
    });
    if (used.count === 0) throw new AppError("INVITATION_GONE");
    const offer = await tx.invitation.findUniqueOrThrow({
      where: { businessId_id: { businessId, id: invitationId } },
    });
    const existing = await tx.membership.findUnique({
      select: { id: true, status: true },
      where: { businessId_personId: { businessId, personId } },
    });
    if (existing && existing.status !== "REMOVED")
      throw new AppError("ALREADY_MEMBER");
    await requireRoom(tx, businessId, "member");
    const membershipId = existing?.id ?? newId();
    const standing = {
      allBranches: offer.allBranches,
      name: offer.name,
      // Whoever comes back starts as their role is now.
      permissions: Prisma.DbNull,
      role: offer.role,
      status: "ACTIVE" as const,
    };
    if (existing)
      await tx.membership.update({
        data: { ...standing, updatedAt: new Date(), version: { increment: 1 } },
        where: { businessId_id: { businessId, id: membershipId } },
      });
    else
      await tx.membership.create({
        data: { ...standing, businessId, id: membershipId, personId },
      });
    // A branch closed since the offer was made is left out.
    const open = await tx.branch.findMany({
      select: { id: true },
      where: { businessId, id: { in: offer.branchIds }, status: "OPEN" },
    });
    await tx.membershipBranch.deleteMany({
      where: { businessId, membershipId },
    });
    await tx.membershipBranch.createMany({
      data: open.map(({ id }) => ({ branchId: id, businessId, membershipId })),
    });
    await appendEvent(tx, {
      aggregateId: membershipId,
      aggregateType: "membership",
      payload: { businessId },
      type: "staff.joined",
    });
    await writeAudit(tx, {
      action: "staff.joined",
      actor: { id: personId, type: "PERSON" },
      after: { role: offer.role },
      realm: session.via,
      resource: { id: membershipId, type: "membership" },
    });
  });
}
