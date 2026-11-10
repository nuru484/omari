import { zAppVersion, zHeartbeat, zSyncPush } from "@omari/core";
import { Router } from "express";
import { access } from "../../platform/access";

import { deviceOf, requireDevice } from "../devices";
import { applyOps } from "./apply-ops.usecase";
import { pull } from "./pull.usecase";

export function syncRoutes(): Router {
  const router = Router();
  router.post(
    "/sync/push",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { ops } = zSyncPush.parse(req.body);
      res.json({ results: await applyOps(deviceOf(res), ops) });
    },
  );
  router.get(
    "/sync/pull",
    access("device"),
    requireDevice,
    async (req, res) => {
      const report = zHeartbeat.parse(req.query);
      const version = zAppVersion.safeParse(req.get("x-app-version"));
      res.json(
        await pull(deviceOf(res), {
          ...(report.cursor ? { cursor: report.cursor } : {}),
          ...(report.oldest ? { oldest: report.oldest } : {}),
          ...(report.queued === undefined ? {} : { queued: report.queued }),
          ...(version.success
            ? { appVersion: req.get("x-app-version") ?? "" }
            : {}),
        }),
      );
    },
  );
  return router;
}
