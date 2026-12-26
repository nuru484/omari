import {
  zAccess,
  zAccessRole,
  zId,
  zInviteStaff,
  zMyProfile,
  zSetPin,
  zStaffStanding,
  zTransferOwnership,
  zUpdateStaff,
} from "@omari/core";
import express, { type Request, type Response, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { MAX_PICTURE_BYTES } from "../../platform/picture";
import { hasSteppedUp, personOf, requirePerson } from "../identity";
import { listRoles, setMemberAccess, setRoleAccess } from "./access.usecase";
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
import { removePhoto, setPhoto } from "./photo.usecase";
import { resetPin, setMyPin } from "./pin.usecase";
import {
  listStaff,
  changeMyself,
  setStanding,
  updateStaff,
} from "./staff.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zMember = z.strictObject({ businessId: zId, membershipId: zId });
const zInvitation = z.strictObject({ businessId: zId, invitationId: zId });
const zRoleIn = z.strictObject({ businessId: zId, role: zAccessRole });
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

  // What each role allows here, and one person's own access: the owner's to say.
  const roles = "/businesses/:businessId/roles";
  const ACCESS = access("access.manage");
  router.get(roles, ACCESS, requirePerson, async (req, res) => {
    res.json({ roles: await listRoles(personOf(res), businessOf(req)) });
  });
  router.put(`${roles}/:role`, ACCESS, requirePerson, async (req, res) => {
    const { businessId, role } = zRoleIn.parse(req.params);
    const { permissions } = zAccess.parse(req.body);
    res.json({
      roles: await setRoleAccess(steppedOf(res), businessId, role, permissions),
    });
  });
  router.put(
    `${staff}/:membershipId/access`,
    ACCESS,
    requirePerson,
    async (req, res) => {
      const { businessId, membershipId } = zMember.parse(req.params);
      const { permissions } = zAccess.parse(req.body);
      res.json(
        await setMemberAccess(
          steppedOf(res),
          businessId,
          membershipId,
          permissions,
        ),
      );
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
    access("profile.edit"),
    requirePerson,
    async (req, res) => {
      const input = zMyProfile.parse(req.body);
      await changeMyself(personOf(res), businessOf(req), input);
      res.status(204).end();
    },
  );

  // Photos: one's own, and that of someone one manages. The body is the
  // picture itself: what it is comes from its bytes.
  const picture = express.raw({ limit: MAX_PICTURE_BYTES, type: () => true });
  const bytesOf = (req: Request) =>
    Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const mine = "/businesses/:businessId/my-photo";
  const MINE = access("profile.edit");
  router.put(mine, MINE, requirePerson, picture, async (req, res) => {
    const business = businessOf(req);
    res.json(await setPhoto(personOf(res), business, null, bytesOf(req)));
  });
  router.post(`${mine}/remove`, MINE, requirePerson, async (req, res) => {
    res.json(await removePhoto(personOf(res), businessOf(req), null));
  });
  const theirs = `${staff}/:membershipId/photo`;
  router.put(theirs, MANAGE, requirePerson, picture, async (req, res) => {
    const { businessId, membershipId } = zMember.parse(req.params);
    res.json(
      await setPhoto(personOf(res), businessId, membershipId, bytesOf(req)),
    );
  });
  router.post(`${theirs}/remove`, MANAGE, requirePerson, async (req, res) => {
    const { businessId, membershipId } = zMember.parse(req.params);
    res.json(await removePhoto(personOf(res), businessId, membershipId));
  });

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
