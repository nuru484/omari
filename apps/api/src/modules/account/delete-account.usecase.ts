import { AppError, canBusinessMove } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { appDb } from "../../platform/db";
import { closeIn } from "../businesses";
import { revokeAllSessions } from "../identity";

/**
 * Deletes a person's account (design 11.5): every session and the password
 * end, they leave each business they work for, and the applications they
 * own are withdrawn. All of it happens in one transaction or not at all.
 *
 * The person's row and number stay, marked deleted, because sales, staff
 * records and the audit trail name them (Appendix B); the number is free to
 * sign up again as somebody new. Someone who owns a business that is open
 * closes it or hands it on first: its staff and records depend on them.
 *
 * ponytail: a deleted person with no business record at all could be
 * erased outright; that belongs with the retention jobs (build plan 9.1).
 */
export function deleteAccount(session: {
  personId: string;
  via: "APP" | "WEB";
}): Promise<void> {
  const { personId } = session;
  return appDb.$transaction(async (tx) => {
    const inBusiness = (businessId: string) =>
      tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
    // The same lock a new business takes: none can start while this runs.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${personId}, 0))`;
    const memberships = await tx.membership.findMany({
      select: {
        business: { select: { status: true } },
        businessId: true,
        id: true,
        role: true,
        status: true,
      },
      where: { personId, status: { not: "REMOVED" } },
    });
    const owned = memberships.filter((member) => member.role === "OWNER");
    if (
      owned.some(({ business }) =>
        ["APPROVED", "SUSPENDED"].includes(business.status),
      )
    )
      throw new AppError("OWNS_BUSINESS");

    for (const member of memberships) {
      const { businessId } = member;
      await inBusiness(businessId);
      if (member.role === "OWNER") {
        // Declined or closed already: the record stays as it ended.
        if (canBusinessMove(member.business.status, "CLOSED"))
          await closeIn(tx, session, businessId);
        continue;
      }
      await tx.membership.update({
        data: {
          pinSalt: null,
          pinVerifier: null,
          status: "REMOVED",
          updatedAt: new Date(),
          version: { increment: 1 },
        },
        where: { businessId_id: { businessId, id: member.id } },
      });
      await writeAudit(tx, {
        action: "staff.removed",
        actor: { id: personId, type: "PERSON" },
        after: { status: "REMOVED" },
        before: { status: member.status },
        realm: session.via,
        resource: { id: member.id, type: "membership" },
      });
    }

    await tx.personCredential.deleteMany({ where: { personId } });
    await revokeAllSessions(tx, personId, "ACCOUNT_DELETED");
    const marked = await tx.person.updateMany({
      data: { deletedAt: new Date() },
      where: { deletedAt: null, id: personId },
    });
    if (marked.count !== 1) throw new AppError("UNAUTHENTICATED");
    await writeAudit(tx, {
      action: "person.deleted",
      actor: { id: personId, type: "PERSON" },
      realm: session.via,
      resource: { id: personId, type: "person" },
    });
  });
}
