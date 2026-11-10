import { AppError, zId, zPayStart } from "@omari/core";
import { Router } from "express";
import { access } from "../../platform/access";
import { z } from "zod";

import type { RawBodyRequest } from "../../app";
import { deviceOf, requireDevice } from "../devices";
import { viewByToken, viewForBusiness } from "./pay-view.usecase";
import { receiveEvent } from "./receive-event.usecase";
import { startAttempt } from "./start-attempt.usecase";

// 128 bits in base62 (design 4.7). Anything else is not a token.
const zToken = z.string().regex(/^[0-9A-Za-z]{22}$/);
const token = (value: unknown): string => {
  const parsed = zToken.safeParse(value);
  if (!parsed.success) throw new AppError("NOT_FOUND", "not a pay token");
  return parsed.data;
};

export function paymentRoutes(): Router {
  const router = Router();

  // The payment page: no account, the token is the only key.
  router.get("/pay/:token", access("public"), async (req, res) => {
    res.json(await viewByToken(token(req.params.token)));
  });
  router.post("/pay/:token/attempts", access("public"), async (req, res) => {
    const payToken = token(req.params.token);
    res
      .status(202)
      .json(await startAttempt(payToken, zPayStart.parse(req.body)));
  });

  // The cashier's phone, while it waits for the customer.
  router.get(
    "/sales/:id/payment",
    access("device"),
    requireDevice,
    async (req, res) => {
      const saleId = zId.parse(req.params.id);
      res.json(await viewForBusiness(deviceOf(res).businessId, saleId));
    },
  );

  // One route a provider. Each checks its own signature scheme.
  router.post("/webhooks/memory", access("public"), async (req, res) => {
    const { rawBody } = req as RawBodyRequest;
    const signed =
      rawBody !== undefined &&
      (await receiveEvent(rawBody, req.get("x-omari-signature")));
    if (!signed) throw new AppError("UNAUTHENTICATED", "bad event signature");
    res.json({ received: true });
  });
  return router;
}
