import { zId, zRegisterDevice, zRenameDevice } from "@omari/core";
import { type Request, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import {
  approveDevice,
  currentDevice,
  listDevices,
  loseDevice,
  registerDevice,
  renameDevice,
  revokeDevice,
} from "./devices.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zDevice = z.strictObject({ businessId: zId, deviceId: zId });
const zPage = z.strictObject({ after: zId.optional() });
const businessOf = (req: Request) => zBusiness.parse(req.params).businessId;

export function deviceRoutes(): Router {
  const router = Router();
  const devices = "/businesses/:businessId/devices";
  const MANAGE = access("device.manage");

  router.get(
    "/me/device",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.json({ device: await currentDevice(personOf(res)) });
    },
  );

  router.get(devices, MANAGE, requirePerson, async (req, res) => {
    const { after } = zPage.parse(req.query);
    res.json(await listDevices(personOf(res), businessOf(req), after));
  });

  router.post(
    devices,
    access("device.register"),
    requirePerson,
    async (req, res) => {
      const input = zRegisterDevice.parse(req.body);
      res
        .status(201)
        .json(await registerDevice(personOf(res), businessOf(req), input));
    },
  );

  router.post(
    `${devices}/:deviceId/approve`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, deviceId } = zDevice.parse(req.params);
      res.json(await approveDevice(personOf(res), businessId, deviceId));
    },
  );

  router.put(
    `${devices}/:deviceId`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, deviceId } = zDevice.parse(req.params);
      const { name } = zRenameDevice.parse(req.body);
      res.json(await renameDevice(personOf(res), businessId, deviceId, name));
    },
  );

  router.post(
    `${devices}/:deviceId/lost`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, deviceId } = zDevice.parse(req.params);
      res.json(await loseDevice(personOf(res), businessId, deviceId));
    },
  );

  router.post(
    `${devices}/:deviceId/revoke`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, deviceId } = zDevice.parse(req.params);
      res.json(await revokeDevice(personOf(res), businessId, deviceId));
    },
  );

  return router;
}
