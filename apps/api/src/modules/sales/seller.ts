import { AppError, can, type MemberRole } from "@omari/core";

import type { DeviceContext } from "../devices";
import type { Tx } from "../../platform/db";

/** The seller exists and may sell here, but is not active now: suspended, or gone. */
export class SellerNotActive extends Error {}

/**
 * The member a sale belongs to: whoever was active on the phone when it was
 * made, or the person signed in on it when the sale names nobody. They must
 * be an active member who may sell, in the phone's branch (design 6.2).
 *
 * A sale by someone no longer active is not refused: it throws
 * `SellerNotActive`, and the sale is held for a manager (design 7.10).
 * `vouched` is that manager accepting it: the sale stands under the
 * member who made it, whatever their status now.
 */

export async function sellerOf(
  tx: Tx,
  device: DeviceContext,
  staffId: string | undefined,
  vouched = false,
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
  if (!can(member.role, "sale.create") || !inBranch) throw refused;
  if (member.status !== "ACTIVE" && !vouched) throw new SellerNotActive();
  return { membershipId: id, personId: member.personId, role: member.role };
}
