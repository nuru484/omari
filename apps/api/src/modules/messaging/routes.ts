import { AppError, zId, zSenderIdRequest } from "@omari/core";
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { access } from "../../platform/access";
import { env } from "../../platform/config";
import { personOf, requirePerson } from "../identity";
import { creditsOf } from "./credits.usecase";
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

  return router;
}
