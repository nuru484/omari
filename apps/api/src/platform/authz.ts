import { AppError, type BusinessStatus, type MemberRole } from "@omari/core";

import { type Tx, withTenant } from "./db";

/**
 * What each role may do. The full catalogue of design Appendix A is seeded
 * with staff (build plan 1.3); a permission is added here with the first
 * use case that needs it.
 */
export const PERMISSIONS = {
  /** Fill in, send and correct the business's application. */
  "business.onboard": ["OWNER"],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Permission = keyof typeof PERMISSIONS;

/** A signed-in person acting inside one business they belong to. */
export interface Actor {
  businessId: string;
  businessStatus: BusinessStatus;
  personId: string;
  role: MemberRole;
  via: "APP" | "WEB";
}

/**
 * Fails closed: the actor's role must hold the permission, and the thing
 * acted on must belong to the actor's business.
 */
export function authorize(
  actor: Actor,
  permission: Permission,
  resource: { businessId: string },
): void {
  const roles: readonly MemberRole[] = PERMISSIONS[permission];
  if (resource.businessId !== actor.businessId || !roles.includes(actor.role))
    throw new AppError("FORBIDDEN", `${actor.role} lacks ${permission}`);
}

/**
 * Runs a use case as a member of a business: one transaction scoped to the
 * business and the person, the membership read inside it, and the
 * permission checked before any work. Someone who is not a member is told
 * the business does not exist.
 */
export function withActor<T>(
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
  permission: Permission,
  work: (tx: Tx, actor: Actor) => Promise<T>,
): Promise<T> {
  return withTenant(businessId, async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.person_id', ${session.personId}, true)`;
    const membership = await tx.membership.findUnique({
      select: { business: { select: { status: true } }, role: true },
      where: {
        businessId_personId: { businessId, personId: session.personId },
      },
    });
    if (!membership) throw new AppError("NOT_FOUND", "not a member");
    const actor: Actor = {
      businessId,
      businessStatus: membership.business.status,
      personId: session.personId,
      role: membership.role,
      via: session.via,
    };
    authorize(actor, permission, { businessId });
    return work(tx, actor);
  });
}
