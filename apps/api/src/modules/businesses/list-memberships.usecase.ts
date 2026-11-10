import type { MembershipView } from "@omari/core";

import { withPerson } from "../../platform/db";

/**
 * The businesses a person belongs to, newest first: what the app reads to
 * decide between onboarding, the status screen and the counter, and what
 * Choose business lists.
 */
export async function listMemberships(
  personId: string,
): Promise<MembershipView[]> {
  const rows = await withPerson(personId, (tx) =>
    tx.membership.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        business: { select: { id: true, name: true, status: true } },
        role: true,
      },
      // A person works for a handful of businesses; this only bounds the read.
      take: 100,
      where: { personId },
    }),
  );
  return rows.map(({ business, role }) => ({
    businessId: business.id,
    name: business.name,
    role,
    status: business.status,
  }));
}
