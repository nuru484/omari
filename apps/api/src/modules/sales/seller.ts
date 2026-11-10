import { AppError, can, type MemberRole } from "@omari/core";

import type { DeviceContext } from "../devices";
import type { Tx } from "../../platform/db";

/**
 * The member a sale belongs to: whoever was active on the phone when it was
 * made, or the person signed in on it when the sale names nobody. They must
 * be an active member who may sell, in the phone's branch (design 6.2).
 *
 * ponytail: a sale by someone since suspended is refused here. Holding it
 * for a manager to accept or reject arrives with held operations (build
 * plan 3.5); until then the phone marks the sale for a person to look at.
 */
export async function sellerOf(
  tx: Tx,
  device: DeviceContext,
  staffId: string | undefined,
): Promise<{ membershipId: string; personId: string; role: MemberRole }> {
  const id = staffId ?? device.membershipId;
  const member = await tx.membership.findUnique({
    select: {
      allBranches: true,
      branches: {
        select: { branchId: true },
        where: { branchId: device.branchId },
      },
      personId: true,
      role: true,
      status: true,
    },
    where: { businessId_id: { businessId: device.businessId, id } },
  });
  const refused = new AppError("FORBIDDEN", `member ${id} may not sell here`);
  if (!member) throw refused;
  const inBranch =
    member.allBranches || member.role === "OWNER" || member.branches.length > 0;
  if (
    member.status !== "ACTIVE" ||
    !can(member.role, "sale.create") ||
    !inBranch
  )
    throw refused;
  return { membershipId: id, personId: member.personId, role: member.role };
}
