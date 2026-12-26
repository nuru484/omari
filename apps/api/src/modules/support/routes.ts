import { zId, zSupportRequest } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { askSupport, mySupportRequests } from "./support.usecase";

const zBusiness = z.strictObject({ businessId: zId });

export function supportRoutes(): Router {
  const router = Router();
  const path = "/businesses/:businessId/support";
  router.get(path, access("business.view"), requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json({ requests: await mySupportRequests(personOf(res), businessId) });
  });
  router.post(
    path,
    access("business.view"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zSupportRequest.parse(req.body);
      await askSupport(personOf(res), businessId, input);
      res.status(204).end();
    },
  );
  return router;
}
