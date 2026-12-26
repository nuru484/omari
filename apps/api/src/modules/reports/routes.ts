import {
  REPORTS,
  zHistoryPeriod,
  zId,
  zReportExport,
  zReportPeriod,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { historyFile, historyLink } from "./history.usecase";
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
  router.post(
    "/businesses/:businessId/sales-history",
    access("report.view_financial"),
    requirePerson,
    async (req, res) => {
      const { businessId } = z
        .strictObject({ businessId: zId })
        .parse(req.params);
      const { branchId, ...days } = zHistoryPeriod.parse(req.body);
      res.json(
        await historyLink(personOf(res), businessId, {
          ...days,
          ...(branchId ? { branchId } : {}),
        }),
      );
    },
  );
  // Fetched by the phone or a browser with no session: the link is the
  // proof, and it ends in ten minutes.
  router.get("/sales-history/:token", access("public"), async (req, res) => {
    const { token } = z
      .strictObject({ token: z.string().max(600) })
      .parse(req.params);
    const { file, period } = await historyFile(token);
    res
      .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .set(
        "Content-Disposition",
        `attachment; filename="sales-history-${period.from}-to-${period.to}.xlsx"`,
      )
      .set("Cache-Control", "no-store")
      .send(file);
  });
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
