import { AppError } from "@omari/core";
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { access } from "../../platform/access";
import { env } from "../../platform/config";
import { readDeliveryReport, recordDeliveryReport } from "./sms.usecase";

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

  return router;
}
