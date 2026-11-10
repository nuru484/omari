import { zDigitalSale } from "@omari/core";
import { Router } from "express";
import { access } from "../../platform/access";

import { deviceOf, requireDevice } from "../devices";
import { requireCurrentApp } from "../release";
import { createDigitalSale } from "./create-digital-sale.usecase";

export function salesRoutes(config: { minimumAppVersion: string }): Router {
  const router = Router();
  // Cash sales arrive through sync. A digital sale is made online, by an
  // app new enough to be trusted with one.
  router.post(
    "/sales/digital",
    access("device"),
    requireDevice,
    requireCurrentApp(config.minimumAppVersion),
    async (req, res) => {
      const record = zDigitalSale.parse(req.body);
      res.status(201).json(await createDigitalSale(deviceOf(res), record));
    },
  );
  return router;
}
