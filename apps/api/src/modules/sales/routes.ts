import {
  zDigitalSale,
  zId,
  zOverrideRequest,
  zSalesFilter,
  zSummaryFilter,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";

import { deviceOf, requireDevice } from "../devices";
import { requireCurrentApp } from "../release";
import { createDigitalSale } from "./create-digital-sale.usecase";
import { giveOverride } from "./override.usecase";
import {
  daySummary,
  getSale,
  listSales,
  receiptByToken,
} from "./read-sales.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zSale = z.strictObject({ businessId: zId, saleId: zId });
const zReceipt = z.strictObject({
  token: z.string().regex(/^[0-9A-Za-z]{22}$/),
});

/** Drops the keys a query left out, so an absent filter is absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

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
  // A manager's PIN, typed on the seller's phone (design 6.4).
  router.post(
    "/sales/overrides",
    access("device"),
    requireDevice,
    async (req, res) => {
      const input = zOverrideRequest.parse(req.body);
      res.status(201).json(await giveOverride(deviceOf(res), input));
    },
  );

  const sales = "/businesses/:businessId/sales";
  const VIEW = access("sale.view_own");
  router.get(sales, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zSalesFilter.parse(req.query));
    res.json(await listSales(personOf(res), businessId, filter));
  });

  // Before the route that takes a sale's id, so "summary" is never read as one.
  router.get(`${sales}/summary`, VIEW, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zSummaryFilter.parse(req.query));
    res.json(await daySummary(personOf(res), businessId, filter));
  });

  router.get(`${sales}/:saleId`, VIEW, requirePerson, async (req, res) => {
    const { businessId, saleId } = zSale.parse(req.params);
    res.json(await getSale(personOf(res), businessId, saleId));
  });

  // A receipt is public by its random token (design 7.19).
  router.get("/receipts/:token", access("public"), async (req, res) => {
    const { token } = zReceipt.parse(req.params);
    res.json(await receiptByToken(token));
  });

  return router;
}
