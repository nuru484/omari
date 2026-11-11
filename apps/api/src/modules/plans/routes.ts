import { zId } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { subscriptionView } from "./subscription";

const zBusiness = z.strictObject({ businessId: zId });

export function plansRoutes(): Router {
  const router = Router();
  // The owner's plan and invoices (design 7.25). Paid on the web only (A7).
  router.get(
    "/businesses/:businessId/subscription",
    access("subscription.manage"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res.json(await subscriptionView(personOf(res), businessId));
    },
  );
  return router;
}
