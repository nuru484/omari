import {
  zAppVersion,
  zAttentionFilter,
  zHeartbeat,
  zId,
  zOpReview,
  zSyncPush,
} from "@omari/core";
import { z } from "zod";
import { Router } from "express";
import { access } from "../../platform/access";

import { admitPush, deviceOf, holdOf, requireDevice } from "../devices";
import { personOf, requirePerson } from "../identity";
import { applyOps } from "./apply-ops.usecase";
import { pull } from "./pull.usecase";
import { listAttention, reviewOp } from "./review.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zOp = z.strictObject({ businessId: zId, opId: zId });

export function syncRoutes(): Router {
  const router = Router();
  router.post(
    "/sync/push",
    access("device"),
    // A revoked phone and a suspended member are let in here only: what
    // they send is held for a manager, never applied (design 7.10).
    admitPush,
    async (req, res) => {
      const { ops } = zSyncPush.parse(req.body);
      res.json({
        results: await applyOps(deviceOf(res), ops, holdOf(res)),
      });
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

  // What a phone sent that the server did not simply apply, for a manager.
  const attention = "/businesses/:businessId/sync/attention";
  const REVIEW = access("sale.approve_override");
  router.get(attention, REVIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zAttentionFilter.parse(req.query);
    res.json(
      await listAttention(personOf(res), businessId, {
        ...(filter.after ? { after: filter.after } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      }),
    );
  });
  router.post(`${attention}/:opId`, REVIEW, requirePerson, async (req, res) => {
    const { businessId, opId } = zOp.parse(req.params);
    const input = zOpReview.parse(req.body);
    res.json(await reviewOp(personOf(res), businessId, opId, input));
  });
  return router;
}
