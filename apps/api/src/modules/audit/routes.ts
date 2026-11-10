import { zAuditFilter, zId } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { listAudit } from "./list-audit.usecase";

const zBusiness = z.strictObject({ businessId: zId });

/** Drops the keys a query left out, so an absent filter is absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

export function auditRoutes(): Router {
  const router = Router();

  router.get(
    "/businesses/:businessId/audit",
    access("audit.view"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const filter = present(zAuditFilter.parse(req.query));
      res.json(await listAudit(personOf(res), businessId, filter));
    },
  );

  return router;
}
