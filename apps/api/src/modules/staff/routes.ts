import {
  zId,
  zInviteStaff,
  zMyName,
  zSetPin,
  zStaffStanding,
  zTransferOwnership,
  zUpdateStaff,
} from "@omari/core";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { hasSteppedUp, personOf, requirePerson } from "../identity";
import {
  acceptInvitation,
  cancelInvitation,
  inviteStaff,
  listInvitations,
  myInvitations,
} from "./invitations.usecase";
import {
  cancelOwnershipTransfer,
  requestOwnershipTransfer,
} from "./ownership.usecase";
import { resetPin, setMyPin } from "./pin.usecase";
import {
  listStaff,
  renameMyself,
  setStanding,
  updateStaff,
} from "./staff.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zMember = z.strictObject({ businessId: zId, membershipId: zId });
const zInvitation = z.strictObject({ businessId: zId, invitationId: zId });
const zPage = z.strictObject({ after: zId.optional() });

const businessOf = (req: Request) => zBusiness.parse(req.params).businessId;
/** The session, with whether it confirmed a code in the last five minutes. */
const steppedOf = (res: Response) => ({
  ...personOf(res),
  steppedUp: hasSteppedUp(res),
});

export function staffRoutes(): Router {
  const router = Router();
  const staff = "/businesses/:businessId/staff";
  const invitations = "/businesses/:businessId/invitations";
  const MANAGE = access("staff.manage");

  router.get(
    "/me/invitations",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.json({ invitations: await myInvitations(personOf(res).personId) });
    },
  );

  router.post(
    "/me/invitations/:businessId/:invitationId/accept",
    access("session"),
    requirePerson,
    async (req, res) => {
      const { businessId, invitationId } = zInvitation.parse(req.params);
      await acceptInvitation(personOf(res), businessId, invitationId);
      res.status(204).end();
    },
  );

  router.get(staff, MANAGE, requirePerson, async (req, res) => {
    const { after } = zPage.parse(req.query);
    res.json(await listStaff(personOf(res), businessOf(req), after));
  });

  router.put(
    `${staff}/:membershipId`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, membershipId } = zMember.parse(req.params);
      const change = zUpdateStaff.parse(req.body);
      res.json(
        await updateStaff(steppedOf(res), businessId, membershipId, change),
      );
    },
  );

  router.put(
    `${staff}/:membershipId/standing`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, membershipId } = zMember.parse(req.params);
      const { status } = zStaffStanding.parse(req.body);
      await setStanding(personOf(res), businessId, membershipId, status);
      res.status(204).end();
    },
  );

  router.post(
    `${staff}/:membershipId/pin-reset`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, membershipId } = zMember.parse(req.params);
      await resetPin(personOf(res), businessId, membershipId);
      res.status(204).end();
    },
  );

  router.put(
    "/businesses/:businessId/my-name",
    access("business.view"),
    requirePerson,
    async (req, res) => {
      const { name } = zMyName.parse(req.body);
      await renameMyself(personOf(res), businessOf(req), name);
      res.status(204).end();
    },
  );

  // A member's own PIN: every role has one.
  router.put(
    "/businesses/:businessId/pin",
    access("business.view"),
    requirePerson,
    async (req, res) => {
      const { pin } = zSetPin.parse(req.body);
      await setMyPin(steppedOf(res), businessOf(req), pin);
      res.status(204).end();
    },
  );

  router.get(invitations, MANAGE, requirePerson, async (req, res) => {
    res.json({
      invitations: await listInvitations(personOf(res), businessOf(req)),
    });
  });

  router.post(invitations, MANAGE, requirePerson, async (req, res) => {
    const input = zInviteStaff.parse(req.body);
    res
      .status(201)
      .json(await inviteStaff(personOf(res), businessOf(req), input));
  });

  router.post(
    `${invitations}/:invitationId/cancel`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, invitationId } = zInvitation.parse(req.params);
      await cancelInvitation(personOf(res), businessId, invitationId);
      res.status(204).end();
    },
  );

  router.post(
    "/businesses/:businessId/ownership-transfer",
    access("ownership.transfer"),
    requirePerson,
    async (req, res) => {
      const { membershipId } = zTransferOwnership.parse(req.body);
      res
        .status(202)
        .json(
          await requestOwnershipTransfer(
            steppedOf(res),
            businessOf(req),
            membershipId,
          ),
        );
    },
  );

  router.post(
    "/businesses/:businessId/ownership-transfer/cancel",
    access("ownership.transfer"),
    requirePerson,
    async (req, res) => {
      await cancelOwnershipTransfer(personOf(res), businessOf(req));
      res.status(204).end();
    },
  );

  return router;
}
