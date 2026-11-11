import { REPORTS, zId, zReportExport, zReportPeriod } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { readReport, recordExport } from "./reports.usecase";

const zReport = z.strictObject({ businessId: zId, name: z.enum(REPORTS) });

export function reportRoutes(): Router {
  const router = Router();
  // Every report is opened by someone who may see reports at all; which
  // ones a role may open, and for which branches, the use case decides.
  router.get(
    "/businesses/:businessId/reports/:name",
    access("report.view_operational"),
    requirePerson,
    async (req, res) => {
      const { businessId, name } = zReport.parse(req.params);
      const period = zReportPeriod.parse(req.query);
      const { branchId, ...days } = period;
      res.json(
        await readReport(personOf(res), businessId, name, {
          ...days,
          ...(branchId ? { branchId } : {}),
        }),
      );
    },
  );
  // Taking a report out is said first, so it is on record (design 7.24).
  router.post(
    "/businesses/:businessId/reports/:name/exports",
    access("report.view_operational"),
    requirePerson,
    async (req, res) => {
      const { businessId, name } = zReport.parse(req.params);
      const { branchId, ...taken } = zReportExport.parse(req.body);
      await recordExport(personOf(res), businessId, name, {
        ...taken,
        ...(branchId ? { branchId } : {}),
      });
      res.status(204).end();
    },
  );
  return router;
}
