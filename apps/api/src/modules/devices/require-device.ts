import type { RequestHandler, Response } from "express";

import { AppError } from "@omari/core";

import { refuseUnlessTrading } from "../../platform/authz";
import { countSessionRequest } from "../../platform/rate-limit";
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
 * Admits a phone that is registered and active for a business that may
 * trade (INV-15), with an active member of that business signed in on it, and
 * refuses everything else before any use case runs. A phone is known by its
 * install: whichever member signs in on it acts through it.
 */
export const requireDevice: RequestHandler = async (req, res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  const session = scheme === "Bearer" && token ? await fromBearer(token) : null;
  if (!session?.installationHash) throw new AppError("UNAUTHENTICATED");
  await countSessionRequest(session.sessionId);
  const device = await deviceByInstallation(
    session.installationHash,
    session.personId,
  );
  // No live registration: the phone was removed, or never put forward.
  if (!device) throw new AppError("DEVICE_REVOKED", "no live registration");
  if (device.status !== "ACTIVE") throw new AppError("DEVICE_PENDING");
  if (device.member?.status !== "ACTIVE")
    throw new AppError("FORBIDDEN", "not an active member of the business");
  refuseUnlessTrading(device.businessStanding);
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

/** Why a phone's operations are kept for a person instead of applied (design 7.10). */
export type HoldReason = "BUSINESS_SUSPENDED" | "DEVICE_REVOKED" | "FORBIDDEN";

/**
 * Admits a phone to push what it holds. Unlike every other device route,
 * a phone that was revoked, a member since suspended and a suspended
 * business are let in: what they sold before is not thrown away, it is
 * held for a manager to accept or reject. Nothing is applied for them.
 */
export const admitPush: RequestHandler = async (req, res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  const session = scheme === "Bearer" && token ? await fromBearer(token) : null;
  if (!session?.installationHash) throw new AppError("UNAUTHENTICATED");
  await countSessionRequest(session.sessionId);
  const device = await deviceByInstallation(
    session.installationHash,
    session.personId,
    true,
  );
  if (!device) throw new AppError("DEVICE_REVOKED", "never registered");
  if (device.status === "PENDING") throw new AppError("DEVICE_PENDING");
  // Whoever is signed in must at least belong to the business: an
  // operation is always somebody's.
  if (!device.member)
    throw new AppError("FORBIDDEN", "not a member of the business");
  // A business stopped for want of verification details keeps what its
  // phones hold: they send it again once the details are in, and nothing
  // sold before the day is left for a manager to wave through.
  if (
    device.businessStanding !== "OPEN" &&
    device.businessStanding !== "SUSPENDED"
  )
    refuseUnlessTrading(device.businessStanding);
  const hold: HoldReason | null =
    device.status === "REVOKED"
      ? "DEVICE_REVOKED"
      : device.businessStanding === "SUSPENDED"
        ? "BUSINESS_SUSPENDED"
        : device.member.status !== "ACTIVE"
          ? "FORBIDDEN"
          : null;
  const context: DeviceContext = {
    branchId: device.branchId,
    businessId: device.businessId,
    code: device.code,
    deviceId: device.deviceId,
    membershipId: device.member.id,
    personId: session.personId,
  };
  res.locals.device = context;
  res.locals.hold = hold;
  next();
};

/** Why `admitPush` let the phone in only to hold what it sends, or null. */
export const holdOf = (res: Response): HoldReason | null =>
  (res.locals.hold as HoldReason | null | undefined) ?? null;

/** The device `requireDevice` admitted. */
export const deviceOf = (res: Response): DeviceContext =>
  res.locals.device as DeviceContext;
