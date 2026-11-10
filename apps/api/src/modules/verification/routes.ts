import {
  DOCUMENT_KINDS,
  zBusinessDetails,
  zFirstBranch,
  zGhanaCardEntry,
  zId,
  zSubmitApplication,
  zTinEntry,
  zWalletEntry,
  zWalletVerify,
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
import { submitApplication } from "./submit-application.usecase";
import { uploadDocument } from "./upload-document.usecase";
import { setWallet, verifyWallet } from "./wallet.usecase";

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

  router.put(`${base}/wallet`, ONBOARD, requirePerson, async (req, res) => {
    const wallet = zWalletEntry.parse(req.body);
    res
      .status(202)
      .json(await setWallet(personOf(res), businessOf(req), wallet));
  });

  router.post(
    `${base}/wallet/verify`,
    ONBOARD,
    requirePerson,
    async (req, res) => {
      const { code } = zWalletVerify.parse(req.body);
      res.json(await verifyWallet(personOf(res), businessOf(req), code));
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
