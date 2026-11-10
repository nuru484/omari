import { AppError } from "@omari/core";
import { Router } from "express";

import type { RawBodyRequest } from "../../app";

import { access } from "../../platform/access";
import { receiveUssd } from "./session.usecase";

export function ussdRoutes(): Router {
  const router = Router();

  // One route a gateway. Each checks its own callbacks: the dialler's
  // number is believed only from a callback that is the gateway's own.
  router.post("/ussd/:gateway", access("public"), async (req, res) => {
    const { rawBody } = req as RawBodyRequest;
    const headers = Object.fromEntries(
      Object.entries(req.headers).map(([name, value]) => [
        name,
        Array.isArray(value) ? value[0] : value,
      ]),
    );
    const reply =
      rawBody !== undefined &&
      (await receiveUssd(String(req.params.gateway), rawBody, headers));
    if (!reply) throw new AppError("UNAUTHENTICATED", "not the gateway's own");
    res.type(reply.contentType).send(reply.body);
  });

  return router;
}
