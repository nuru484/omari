import type { RequestHandler, Response } from "express";

import { AppError } from "@omari/core";

import { fromBearer } from "../identity";
import { deviceByInstallation } from "./infra/device-lookup";

/** The verified phone a request comes from. Scope is taken from here, never from the body. */
export interface DeviceContext {
  branchId: string;
  businessId: string;
  code: string;
  deviceId: string;
  /** The membership of the person signed in on the phone. */
  membershipId: string;
  personId: string;
}

/**
 * Admits a phone that is registered and active for an approved business
 * (INV-15), with an active member of that business signed in on it, and
 * refuses everything else before any use case runs. A phone is known by its
 * install: whichever member signs in on it acts through it.
 */
export const requireDevice: RequestHandler = async (req, res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  const session = scheme === "Bearer" && token ? await fromBearer(token) : null;
  if (!session?.installationHash) throw new AppError("UNAUTHENTICATED");
  const device = await deviceByInstallation(
    session.installationHash,
    session.personId,
  );
  // No live registration: the phone was removed, or never put forward.
  if (!device) throw new AppError("DEVICE_REVOKED", "no live registration");
  if (device.status !== "ACTIVE") throw new AppError("DEVICE_PENDING");
  if (device.member?.status !== "ACTIVE")
    throw new AppError("FORBIDDEN", "not an active member of the business");
  if (device.businessStatus !== "APPROVED")
    throw new AppError(
      device.businessStatus === "SUSPENDED"
        ? "BUSINESS_SUSPENDED"
        : "BUSINESS_NOT_APPROVED",
    );
  const context: DeviceContext = {
    branchId: device.branchId,
    businessId: device.businessId,
    code: device.code,
    deviceId: device.deviceId,
    membershipId: device.member.id,
    personId: session.personId,
  };
  res.locals.device = context;
  next();
};

/** The device `requireDevice` admitted. */
export const deviceOf = (res: Response): DeviceContext =>
  res.locals.device as DeviceContext;
