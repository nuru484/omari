import {
  AppError,
  type BusinessCategory,
  type BusinessRegistration,
  merchantCode,
  newId,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { isUniqueViolation, withTenant } from "../../platform/db";

/**
 * Starts a business as a draft application, with the person as its owner.
 * A person finishes or abandons one draft before starting another, so a
 * retried request cannot leave two. Owning several businesses is allowed
 * and flagged for the reviewer at submission (design 7.2).
 */
export async function createBusiness(
  session: { personId: string; via: "APP" | "WEB" },
  details: {
    category: BusinessCategory;
    name: string;
    registration: BusinessRegistration;
  },
): Promise<{ businessId: string }> {
  const { personId } = session;
  // A merchant code is random; on the rare clash, draw another.
  for (let draw = 0; ; draw++) {
    const businessId = newId();
    try {
      await withTenant(businessId, async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
        // Two requests from one person wait for each other here.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${personId}, 0))`;
        const drafting = await tx.membership.count({
          where: { business: { status: "DRAFT" }, personId, role: "OWNER" },
        });
        if (drafting > 0)
          throw new AppError("CONFLICT", "person already has a draft business");
        await tx.business.create({
          data: { ...details, id: businessId, merchantCode: merchantCode() },
        });
        await tx.membership.create({
          data: { businessId, id: newId(), personId, role: "OWNER" },
        });
        await tx.verificationCase.create({ data: { businessId } });
        await tx.businessSettings.create({ data: { businessId } });
        await writeAudit(tx, {
          action: "business.created",
          actor: { id: personId, type: "PERSON" },
          after: details,
          realm: session.via,
          resource: { id: businessId, type: "business" },
        });
      });
      return { businessId };
    } catch (error) {
      if (!isUniqueViolation(error) || draw >= 4) throw error;
    }
  }
}
