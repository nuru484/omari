import {
  AppError,
  DOCUMENT_KINDS,
  zBusinessDetails,
  zFirstBranch,
  zGhanaCardEntry,
  zId,
  zSubmitApplication,
  zStartBusiness,
  zTinEntry,
} from "@omari/core";
import express, { type Request, Router } from "express";
import { z } from "zod";
import { access } from "../../platform/access";

import { personOf, requirePerson } from "../identity";
import { MAX_DOCUMENT_BYTES } from "./domain/files";
import {
  getApplication,
  saveBranch,
  saveBusinessTin,
  saveDetails,
  saveGhanaCard,
} from "./save-steps.usecase";
import { startBusiness } from "./start-business.usecase";
import { submitApplication } from "./submit-application.usecase";
import { uploadDocument } from "./upload-document.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zDocument = z.strictObject({
  businessId: zId,
  kind: z.enum(DOCUMENT_KINDS),
});

const businessOf = (req: Request) => zBusiness.parse(req.params).businessId;

/** A business's application, for its owner (design 7.2). */
export function verificationRoutes(): Router {
  const router = Router();
  const base = "/businesses/:businessId/onboarding";
  const ONBOARD = access("business.onboard");

  router.post(
    "/businesses",
    access("session"),
    requirePerson,
    async (req, res) => {
      // An app from before 19 Dec 2026 sends the verification details here,
      // with no network and no terms accepted. Its version number is the same
      // as its replacement's, so its request is what tells them apart.
      if (zBusinessDetails.safeParse(req.body).success)
        throw new AppError("APP_VERSION_TOO_OLD");
      const details = zStartBusiness.parse(req.body);
      res.status(201).json(await startBusiness(personOf(res), details));
    },
  );

  router.get(base, ONBOARD, requirePerson, async (req, res) => {
    res.json(await getApplication(personOf(res), businessOf(req)));
  });

  router.put(`${base}/details`, ONBOARD, requirePerson, async (req, res) => {
    const details = zBusinessDetails.parse(req.body);
    res.json(await saveDetails(personOf(res), businessOf(req), details));
  });

  router.put(`${base}/branch`, ONBOARD, requirePerson, async (req, res) => {
    const branch = zFirstBranch.parse(req.body);
    res.json(await saveBranch(personOf(res), businessOf(req), branch));
  });

  router.put(`${base}/ghana-card`, ONBOARD, requirePerson, async (req, res) => {
    const { number } = zGhanaCardEntry.parse(req.body);
    res.json(await saveGhanaCard(personOf(res), businessOf(req), number));
  });

  router.put(`${base}/tin`, ONBOARD, requirePerson, async (req, res) => {
    const { tin } = zTinEntry.parse(req.body);
    res.json(await saveBusinessTin(personOf(res), businessOf(req), tin));
  });

  // The body is the file itself. Its declared type is ignored: the use case
  // reads what it is from its bytes.
  router.put(
    `${base}/documents/:kind`,
    ONBOARD,
    requirePerson,
    express.raw({ limit: MAX_DOCUMENT_BYTES, type: () => true }),
    async (req, res) => {
      const { businessId, kind } = zDocument.parse(req.params);
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res
        .status(201)
        .json(await uploadDocument(personOf(res), businessId, kind, bytes));
    },
  );

  router.post(`${base}/submit`, ONBOARD, requirePerson, async (req, res) => {
    const { termsVersion } = zSubmitApplication.parse(req.body);
    res.json(
      await submitApplication(personOf(res), businessOf(req), termsVersion),
    );
  });

  return router;
}
