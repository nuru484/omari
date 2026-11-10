import { createHash } from "node:crypto";

import type {
  BusinessStatus,
  DeviceStatus,
} from "../../../../generated/prisma/client";
import { opsDb } from "../../../platform/db";

export interface DeviceRecord {
  branchId: string;
  businessId: string;
  businessStatus: BusinessStatus;
  code: string;
  deviceId: string;
  status: DeviceStatus;
}

/**
 * Finds the phone a bearer token belongs to. The business is not known until
 * the token is read, so this one narrow lookup runs as omari_ops and returns
 * only what scopes the request (design 3.6). Everything after it runs under
 * the business's row-level security.
 */
export async function deviceByToken(
  token: string,
): Promise<DeviceRecord | null> {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const device = await opsDb.device.findUnique({
    select: {
      branch: { select: { business: { select: { status: true } } } },
      branchId: true,
      businessId: true,
      code: true,
      id: true,
      status: true,
    },
    where: { tokenHash },
  });
  if (!device) return null;
  return {
    branchId: device.branchId,
    businessId: device.businessId,
    businessStatus: device.branch.business.status,
    code: device.code,
    deviceId: device.id,
    status: device.status,
  };
}
