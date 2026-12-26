import { zId, zNotificationsRead } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { markNotifications, readNotifications } from "./read";

const zBusiness = z.strictObject({ businessId: zId });
export const zNotificationsPage = z.strictObject({ after: zId.optional() });

export function notificationRoutes(): Router {
  const router = Router();
  const path = "/businesses/:businessId/notifications";
  router.get(path, access("business.view"), requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { after } = zNotificationsPage.parse(req.query);
    res.json(await readNotifications(personOf(res), businessId, after));
  });
  router.post(
    `${path}/read`,
    access("business.view"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { ids } = zNotificationsRead.parse(req.body);
      await markNotifications(personOf(res), businessId, ids);
      res.status(204).end();
    },
  );
  return router;
}
