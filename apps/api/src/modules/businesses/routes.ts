import { zBusinessDetails } from "@omari/core";
import { Router } from "express";

import { personOf, requirePerson } from "../identity";
import { createBusiness } from "./create-business.usecase";
import { listMemberships } from "./list-memberships.usecase";

export function businessRoutes(): Router {
  const router = Router();

  router.get("/me/businesses", requirePerson, async (_req, res) => {
    res.json({ businesses: await listMemberships(personOf(res).personId) });
  });

  router.post("/businesses", requirePerson, async (req, res) => {
    const details = zBusinessDetails.parse(req.body);
    res.status(201).json(await createBusiness(personOf(res), details));
  });

  return router;
}
