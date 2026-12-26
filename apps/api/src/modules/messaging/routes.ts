import {
  AppError,
  zCampaignPreview,
  zCampaignStart,
  zId,
  zOwnSmsInput,
  zOwnSmsSwitch,
  zSenderIdRequest,
} from "@omari/core";
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { access } from "../../platform/access";
import { env } from "../../platform/config";
import { personOf, requirePerson } from "../identity";
import {
  changeCampaign,
  getCampaign,
  listCampaigns,
  previewCampaign,
  startCampaign,
} from "./campaigns.usecase";
import { creditsOf } from "./credits.usecase";
import {
  buyOwnSms,
  ownSmsOf,
  removeOwnSms,
  saveOwnSms,
  switchOwnSms,
} from "./own-sms.usecase";
import { requestSenderId, senderIdOf } from "./sender-id.usecase";
import { readDeliveryReport, recordDeliveryReport } from "./sms.usecase";

const zBusiness = z.strictObject({ businessId: zId });

const zReport = z.strictObject({
  provider: z.enum(["frog", "arkesel"]),
  secret: z.string().min(1).max(200),
});

const same = (given: string, expected: string): boolean => {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
};

export function messagingRoutes(): Router {
  const router = Router();

  // The providers sign nothing, so the address they report to carries a
  // secret. A wrong one looks like a route that is not there. A report is
  // always acknowledged, whatever it is about, so a provider never keeps
  // sending what it has already said.
  router.post(
    "/webhooks/sms/:provider/:secret",
    access("public"),
    async (req, res) => {
      const { provider, secret } = zReport.parse(req.params);
      if (!env.SMS_WEBHOOK_SECRET || !same(secret, env.SMS_WEBHOOK_SECRET))
        throw new AppError("NOT_FOUND", "no such route");
      const matched = await recordDeliveryReport(
        readDeliveryReport(provider, req.body),
      );
      res.json({ matched });
    },
  );

  // A business's SMS credits (design 7.21).
  router.get(
    "/businesses/:businessId/sms-credits",
    access("campaign.manage"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { after } = z
        .strictObject({ after: zId.optional() })
        .parse(req.query);
      res.json(await creditsOf(personOf(res), businessId, after));
    },
  );

  // The name a business's messages come from (design 7.20).
  const sender = "/businesses/:businessId/sender-id";
  const MANAGE = access("campaign.manage");
  router.get(sender, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await senderIdOf(personOf(res), businessId));
  });
  router.post(sender, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { name } = zSenderIdRequest.parse(req.body);
    res
      .status(201)
      .json(await requestSenderId(personOf(res), businessId, name));
  });

  // The business's own account at an SMS provider.
  const own = "/businesses/:businessId/own-sms";
  const OWN = access("settings.business");
  router.get(own, OWN, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await ownSmsOf(personOf(res), businessId));
  });
  router.post(`${own}/purchase`, OWN, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.status(201).json(await buyOwnSms(personOf(res), businessId));
  });
  router.put(own, OWN, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zOwnSmsInput.parse(req.body);
    res.json(await saveOwnSms(personOf(res), businessId, input));
  });
  router.put(`${own}/enabled`, OWN, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { enabled } = zOwnSmsSwitch.parse(req.body);
    res.json(await switchOwnSms(personOf(res), businessId, enabled));
  });
  router.post(`${own}/remove`, OWN, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await removeOwnSms(personOf(res), businessId));
  });

  // Messages to many customers (design 7.20).
  const campaigns = "/businesses/:businessId/campaigns";
  const zCampaign = z.strictObject({ businessId: zId, campaignId: zId });
  router.get(campaigns, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { after } = z
      .strictObject({ after: zId.optional() })
      .parse(req.query);
    res.json(await listCampaigns(personOf(res), businessId, after));
  });
  // Before the route that takes a campaign's id, so "preview" is never read as one.
  router.post(
    `${campaigns}/preview`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zCampaignPreview.parse(req.body);
      res.json(await previewCampaign(personOf(res), businessId, input));
    },
  );
  router.post(campaigns, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zCampaignStart.parse(req.body);
    res.status(201).json(await startCampaign(personOf(res), businessId, input));
  });
  router.get(
    `${campaigns}/:campaignId`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, campaignId } = zCampaign.parse(req.params);
      res.json(await getCampaign(personOf(res), businessId, campaignId));
    },
  );
  router.post(
    `${campaigns}/:campaignId/:action`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { action, businessId, campaignId } = zCampaign
        .extend({ action: z.enum(["cancel", "pause", "resume"]) })
        .parse(req.params);
      res.json(
        await changeCampaign(personOf(res), businessId, campaignId, action),
      );
    },
  );

  return router;
}
