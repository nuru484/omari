import {
  AppError,
  readStatementNumber,
  REPORTS,
  STATEMENT_FORMATS,
  zHistoryPeriod,
  zId,
  zReportExport,
  zReportPeriod,
  zStatementPeriod,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { sendZip } from "../../platform/zip";
import { personOf, requirePerson } from "../identity";
import { historyFile, historyLink } from "./history.usecase";
import { readReport, recordExport } from "./reports.usecase";
import {
  askStatementFile,
  openStatementFile,
  readStatementFile,
} from "./statement-file.usecase";
import {
  checkStatement,
  listStatements,
  makeStatement,
  readStatement,
} from "./statement.usecase";

const EXCEL =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const zBusiness = z.strictObject({ businessId: zId });
const zStatement = z.strictObject({ businessId: zId, id: zId });
const zToken = z.strictObject({ token: z.string().max(600) });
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
      const { businessId } = zBusiness.parse(req.params);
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
    const { token } = zToken.parse(req.params);
    const { file, period } = await historyFile(token);
    await sendZip(res, file, {
      name: `sales-history-${period.from}-to-${period.to}.xlsx`,
      type: EXCEL,
    });
  });

  const statements = "/businesses/:businessId/statements";
  const MONEY = access("report.view_financial");
  router.get(statements, MONEY, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await listStatements(personOf(res), businessId));
  });
  router.post(statements, MONEY, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { branchId, ...days } = zStatementPeriod.parse(req.body);
    res.status(201).json(
      await makeStatement(personOf(res), businessId, {
        ...days,
        ...(branchId ? { branchId } : {}),
      }),
    );
  });
  router.get(`${statements}/:id`, MONEY, requirePerson, async (req, res) => {
    const { businessId, id } = zStatement.parse(req.params);
    res.json(await readStatement(personOf(res), businessId, id));
  });
  // The worker makes the file: asking answers at once, and is asked again
  // until it is ready.
  router.post(
    `${statements}/:id/files`,
    MONEY,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zStatement.parse(req.params);
      const { format } = z
        .strictObject({ format: z.enum(STATEMENT_FORMATS) })
        .parse(req.body);
      res
        .status(202)
        .json(await askStatementFile(personOf(res), businessId, id, format));
    },
  );
  router.get(
    `${statements}/:id/files/:fileId`,
    MONEY,
    requirePerson,
    async (req, res) => {
      const { businessId, fileId, id } = zStatement
        .extend({ fileId: zId })
        .parse(req.params);
      res.json(await readStatementFile(personOf(res), businessId, id, fileId));
    },
  );
  // Read with no session, as a sales history is: the link is the proof.
  router.get("/statement-files/:token", access("public"), async (req, res) => {
    const { token } = zToken.parse(req.params);
    const { body, format, name, size } = await openStatementFile(token);
    await sendZip(
      res,
      { body, length: size },
      { name, type: format === "PDF" ? "application/pdf" : EXCEL },
    );
  });
  // A lender with the paper in hand: its number is all they need.
  router.get("/statements/:number", access("public"), async (req, res) => {
    const { number } = z
      .strictObject({ number: z.string().max(40) })
      .parse(req.params);
    const read = readStatementNumber(number);
    if (!read) throw new AppError("NOT_FOUND", "not a statement number");
    res.json(await checkStatement(read, req.ip ?? ""));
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
