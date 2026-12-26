import {
  type PlaceNear,
  zAppSettings,
  zBranding,
  zBranchInput,
  zGeoPoint,
  zId,
} from "@omari/core";
import express, { type Request, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { placeNear } from "../../platform/geocoder";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { readAppSettings, saveAppSettings } from "./app-settings.usecase";
import { removeLogo, saveBranding, setLogo } from "./branding.usecase";
import {
  closeBranch,
  createBranch,
  listBranches,
  updateBranch,
} from "./branches.usecase";
import { closeBusiness } from "./close-business.usecase";
import { exportFile, exportLink } from "./export.usecase";
import { listMemberships } from "./list-memberships.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zBranch = z.strictObject({ branchId: zId, businessId: zId });
const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const businessOf = (req: Request) => zBusiness.parse(req.params).businessId;

export function businessRoutes(): Router {
  const router = Router();
  const branches = "/businesses/:businessId/branches";

  router.get(
    "/me/businesses",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.json({ businesses: await listMemberships(personOf(res).personId) });
    },
  );

  // The name of the place at a point, for a branch's "use my current
  // location". Only the point leaves the server, never who asked.
  router.get(
    "/places/near",
    access("session"),
    requirePerson,
    async (req, res) => {
      const point = zGeoPoint.parse({
        latitude: Number(req.query.latitude),
        longitude: Number(req.query.longitude),
      });
      res.json({ place: await placeNear(point) } satisfies PlaceNear);
    },
  );

  router.post(
    "/businesses/:businessId/close",
    access("business.close"),
    requirePerson,
    requireStepUp,
    async (req, res) => {
      await closeBusiness(personOf(res), businessOf(req));
      res.status(204).end();
    },
  );

  router.post(
    "/businesses/:businessId/export",
    access("customer.export"),
    requirePerson,
    requireStepUp,
    async (req, res) => {
      res.json(await exportLink(personOf(res), businessOf(req)));
    },
  );
  // Opened by the phone's browser, which holds no session: the link is the
  // proof, and it ends in ten minutes.
  router.get("/exports/:token", access("public"), async (req, res) => {
    const { token } = z
      .strictObject({ token: z.string().max(600) })
      .parse(req.params);
    res
      .type("application/zip")
      .set("Content-Disposition", 'attachment; filename="omari-records.zip"')
      .set("Cache-Control", "no-store")
      .send(await exportFile(token));
  });

  const branding = "/businesses/:businessId/branding";
  const BRANDING = access("settings.business");
  router.put(branding, BRANDING, requirePerson, async (req, res) => {
    const input = zBranding.parse(req.body);
    res.json(await saveBranding(personOf(res), businessOf(req), input));
  });
  // The body is the picture itself: what it is comes from its bytes.
  router.put(
    `${branding}/logo`,
    BRANDING,
    requirePerson,
    express.raw({ limit: MAX_LOGO_BYTES, type: () => true }),
    async (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.json(await setLogo(personOf(res), businessOf(req), bytes));
    },
  );
  router.post(
    `${branding}/logo/remove`,
    BRANDING,
    requirePerson,
    async (req, res) => {
      res.json(await removeLogo(personOf(res), businessOf(req)));
    },
  );

  const appSettings = "/businesses/:businessId/app-settings";
  router.get(
    appSettings,
    access("settings.business"),
    requirePerson,
    async (req, res) => {
      res.json(await readAppSettings(personOf(res), businessOf(req)));
    },
  );
  router.put(
    appSettings,
    access("settings.business"),
    requirePerson,
    async (req, res) => {
      const input = zAppSettings.parse(req.body);
      await saveAppSettings(personOf(res), businessOf(req), input);
      res.status(204).end();
    },
  );

  router.get(
    branches,
    access("business.view"),
    requirePerson,
    async (req, res) => {
      res.json({
        branches: await listBranches(personOf(res), businessOf(req)),
      });
    },
  );

  router.post(
    branches,
    access("branch.manage"),
    requirePerson,
    async (req, res) => {
      const input = zBranchInput.parse(req.body);
      res
        .status(201)
        .json(await createBranch(personOf(res), businessOf(req), input));
    },
  );

  router.put(
    `${branches}/:branchId`,
    access("branch.manage"),
    requirePerson,
    async (req, res) => {
      const { branchId, businessId } = zBranch.parse(req.params);
      const input = zBranchInput.parse(req.body);
      res.json(await updateBranch(personOf(res), businessId, branchId, input));
    },
  );

  router.post(
    `${branches}/:branchId/close`,
    access("branch.manage"),
    requirePerson,
    async (req, res) => {
      const { branchId, businessId } = zBranch.parse(req.params);
      res.json(await closeBranch(personOf(res), businessId, branchId));
    },
  );

  return router;
}
