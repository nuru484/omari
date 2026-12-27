import { businessStanding, type MembershipView } from "@omari/core";

import { BRAND, pictureUrl, toBrand } from "../../platform/brand";
import { permissionsIn } from "../../platform/authz";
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
        business: {
          select: {
            ...BRAND,
            id: true,
            madeToOrder: true,
            name: true,
            rolePermissions: true,
            status: true,
            verificationDueAt: true,
          },
        },
        id: true,
        name: true,
        person: { select: { email: true } },
        permissions: true,
        photoKey: true,
        pinVerifier: true,
        role: true,
      },
      // A person works for a handful of businesses; this only bounds the read.
      take: 100,
      // Someone removed or suspended has no business to open here.
      where: { personId, status: "ACTIVE" },
    }),
  );
  return rows.map(
    ({
      business,
      id,
      name,
      permissions,
      person,
      photoKey,
      pinVerifier,
      role,
    }) => ({
      brand: toBrand(business),
      businessId: business.id,
      hasPin: pinVerifier !== null,
      madeToOrder: business.madeToOrder,
      membershipId: id,
      myEmail: person.email,
      myName: name,
      myPhotoUrl: pictureUrl(photoKey),
      name: business.name,
      permissions: permissionsIn({ business, permissions, role }),
      role,
      standing: businessStanding(business.status, business.verificationDueAt),
      status: business.status,
      verificationDueAt: business.verificationDueAt.toISOString(),
    }),
  );
}
