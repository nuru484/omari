import type { RequestHandler, Response } from "express";

import { AppError } from "@omari/core";

import { deviceByToken } from "./infra/device-lookup";

/** The verified phone a request comes from. Scope is taken from here, never from the body. */
export interface DeviceContext {
  branchId: string;
  businessId: string;
  code: string;
  deviceId: string;
}

/**
 * Admits an active phone of an approved business (INV-15) and refuses
 * everything else before any use case runs.
 */
export const requireDevice: RequestHandler = async (req, res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  if (scheme !== "Bearer" || !token) throw new AppError("UNAUTHENTICATED");
  const device = await deviceByToken(token);
  if (!device) throw new AppError("UNAUTHENTICATED", "unknown device token");
  if (device.status !== "ACTIVE")
    throw new AppError(
      device.status === "PENDING" ? "DEVICE_PENDING" : "DEVICE_REVOKED",
    );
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
  };
  res.locals.device = context;
  next();
};

/** The device `requireDevice` admitted. */
export const deviceOf = (res: Response): DeviceContext =>
  res.locals.device as DeviceContext;
