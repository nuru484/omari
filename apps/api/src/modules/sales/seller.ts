import { AppError, can, type MemberRole, type Permission } from "@omari/core";

import type { DeviceContext } from "../devices";
import { ACCESS, permissionsIn } from "../../platform/authz";
import type { Tx } from "../../platform/db";

/** Where a sale is made and by whom: at a phone, or in a browser, which has no phone. */
export type SellingPlace = Omit<DeviceContext, "code" | "deviceId"> & {
  deviceId: null | string;
};

/** The seller exists, but may not do this now: suspended, gone, or no longer allowed to. */
export class SellerNotActive extends AppError {
  constructor() {
    super("FORBIDDEN", "may not sell here now");
  }
}

/**
 * The member a sale belongs to: whoever was active on the phone when it was
 * made, or the person signed in on it when the sale names nobody. They must
 * be an active member who may sell, in the phone's branch (design 6.2).
 *
 * A sale by someone no longer active, or whose access was taken since, is
 * not refused: it throws
 * `SellerNotActive`, and the sale is held for a manager (design 7.10).
 * `vouched` is that manager accepting it: the sale stands under the
 * member who made it, whatever their status now.
 */

export async function sellerOf(
  tx: Tx,
  device: SellingPlace,
  staffId: string | undefined,
  permission: Permission,
  vouched = false,
): Promise<{
  membershipId: string;
  permissions: readonly Permission[];
  personId: string;
  role: MemberRole;
}> {
  const id = staffId ?? device.membershipId;
  const member = await tx.membership.findUnique({
    select: {
      allBranches: true,
      branches: {
        select: { branchId: true },
        where: { branchId: device.branchId },
      },
      ...ACCESS,
      personId: true,
      status: true,
    },
    where: { businessId_id: { businessId: device.businessId, id } },
  });
  const refused = new AppError("FORBIDDEN", `member ${id} may not sell here`);
  if (!member) throw refused;
  const inBranch =
    member.allBranches || member.role === "OWNER" || member.branches.length > 0;
  if (!inBranch) throw refused;
  const permissions = permissionsIn(member);
  if (
    !vouched &&
    (member.status !== "ACTIVE" || !can({ permissions }, permission))
  )
    throw new SellerNotActive();
  return {
    membershipId: id,
    permissions,
    personId: member.personId,
    role: member.role,
  };
}
