import { type BusinessStanding, businessStanding } from "@omari/core";

import type {
  DeviceStatus,
  MembershipStatus,
} from "../../../../generated/prisma/client";
import { opsDb } from "../../../platform/db";

export interface DeviceRecord {
  branchId: string;
  businessId: string;
  /** Whether the business may trade now, and if not, why (design 7.2). */
  businessStanding: BusinessStanding;
  code: string;
  deviceId: string;
  /** The signed-in person's membership in the phone's business, if any. */
  member: { id: string; status: MembershipStatus } | null;
  name: null | string;
  status: DeviceStatus;
}

/**
 * Finds the live registration of an install. The business is not known
 * until the install is looked up, so this one narrow read runs as omari_ops
 * and returns only what scopes the request (design 3.6). Everything after
 * it runs under the business's row-level security. An install has at most
 * one registration that is not revoked.
 */
export async function deviceByInstallation(
  installationHash: string,
  personId: string,
  /**
   * Also finds a registration that was revoked, the newest first, when no
   * live one exists: what a revoked phone still holds is heard, and held.
   */
  revokedToo = false,
): Promise<DeviceRecord | null> {
  const device = await opsDb.device.findFirst({
    // ACTIVE and PENDING sort before REVOKED, so a live one wins.
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    select: {
      branch: {
        select: {
          business: {
            select: {
              memberships: {
                select: { id: true, status: true },
                where: { personId },
              },
              status: true,
              verificationDueAt: true,
            },
          },
        },
      },
      branchId: true,
      businessId: true,
      code: true,
      id: true,
      name: true,
      status: true,
    },
    where: {
      installationHash,
      ...(revokedToo ? {} : { status: { not: "REVOKED" } }),
    },
  });
  if (!device) return null;
  return {
    branchId: device.branchId,
    businessId: device.businessId,
    businessStanding: businessStanding(
      device.branch.business.status,
      device.branch.business.verificationDueAt,
    ),
    code: device.code,
    deviceId: device.id,
    member: device.branch.business.memberships[0] ?? null,
    name: device.name,
    status: device.status,
  };
}
