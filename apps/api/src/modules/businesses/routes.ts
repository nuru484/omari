import {
  type PlaceNear,
  zBranchInput,
  zBusinessDetails,
  zGeoPoint,
  zId,
} from "@omari/core";
import { type Request, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { placeNear } from "../../platform/geocoder";
import { personOf, requirePerson, requireStepUp } from "../identity";
import {
  closeBranch,
  createBranch,
  listBranches,
  updateBranch,
} from "./branches.usecase";
import { closeBusiness } from "./close-business.usecase";
import { createBusiness } from "./create-business.usecase";
import { listMemberships } from "./list-memberships.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zBranch = z.strictObject({ branchId: zId, businessId: zId });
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
    "/businesses",
    access("session"),
    requirePerson,
    async (req, res) => {
      const details = zBusinessDetails.parse(req.body);
      res.status(201).json(await createBusiness(personOf(res), details));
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
