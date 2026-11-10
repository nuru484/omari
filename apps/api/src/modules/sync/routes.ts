import { zId, zSyncPush } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { deviceOf, requireDevice } from "../devices";
import { applyOps } from "./apply-ops.usecase";
import { pull } from "./pull.usecase";

const zPullQuery = z.strictObject({ after: zId.optional() });

export function syncRoutes(): Router {
  const router = Router();
  router.post("/sync/push", requireDevice, async (req, res) => {
    const { ops } = zSyncPush.parse(req.body);
    res.json({ results: await applyOps(deviceOf(res), ops) });
  });
  router.get("/sync/pull", requireDevice, async (req, res) => {
    const { after } = zPullQuery.parse(req.query);
    res.json(await pull(deviceOf(res), after));
  });
  return router;
}
