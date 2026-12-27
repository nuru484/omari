import {
  upgradeDigitalSale,
  zAttachInput,
  zDigitalSale,
  zDigitalSaleRecord,
  zId,
  zOverrideRequest,
  zReceiptSettings,
  zReturnInput,
  zSalesFilter,
  zSummaryFilter,
  zExpiryCheck,
  zWebQuote,
  zWebSale,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";

import { deviceOf, requireDevice } from "../devices";
import { requireCurrentApp } from "../release";
import { attachAtCounter, attachByMember } from "./attach-details.usecase";
import { expiredAtCounter } from "./batches";
import { createDigitalSale } from "./create-digital-sale.usecase";
import { cancelDigitalSale } from "./end-digital-sale.usecase";
import { giveOverride } from "./override.usecase";
import {
  daySummary,
  getSale,
  listSales,
  receiptByToken,
  saleAtCounter,
  unexplainedAtCounter,
} from "./read-sales.usecase";
import { receiptSettings, saveReceiptSettings } from "./receipt";
import {
  cancelWebSale,
  quoteWebSale,
  sellable,
  sellOnWeb,
} from "./web-sale.usecase";
import { returnAtCounter, returnByMember } from "./return-sale.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zSale = z.strictObject({ businessId: zId, saleId: zId });
const zSellable = z.strictObject({
  branchId: zId,
  search: z.string().trim().min(1).max(120).optional(),
});
const zCounterSale = z.strictObject({ saleId: zId });
/** A return from a phone also says who was active on it. */
const zCounterReturn = zReturnInput.extend({ staffId: zId.optional() });
const zCounterAttach = zAttachInput.extend({ staffId: zId.optional() });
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
      // An app that has not updated sends the first shape of a digital
      // sale: it is read as today's, and never refused for being old.
      const old = zDigitalSale.safeParse(req.body);
      const record = old.success
        ? upgradeDigitalSale(old.data)
        : zDigitalSaleRecord.parse(req.body);
      res.status(201).json(await createDigitalSale(deviceOf(res), record));
    },
  );
  // The cashier gives up a sale that is waiting to be paid.
  router.post(
    "/sales/:saleId/cancel",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { saleId } = zCounterSale.parse(req.params);
      await cancelDigitalSale(deviceOf(res), saleId);
      res.status(204).end();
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

  // Asked by a counter before it sells: would any of this take stock past
  // its date? Online, a cashier is then stopped until a manager approves.
  router.post(
    "/sales/expiry-check",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { lines } = zExpiryCheck.parse(req.body);
      res.json({ expired: await expiredAtCounter(deviceOf(res), lines) });
    },
  );

  // Paid from the shop's own QR and not yet explained. Before the route
  // that takes a sale's id, so "unexplained" is never read as one.
  router.get(
    "/sales/unexplained",
    access("device"),
    requireDevice,
    async (_req, res) => {
      res.json({ sales: await unexplainedAtCounter(deviceOf(res)) });
    },
  );
  // The counter reads a sale of its own branch to take a return of it,
  // as whoever is active on the phone.
  router.get(
    "/sales/:saleId",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { saleId } = zCounterSale.parse(req.params);
      res.json(await saleAtCounter(deviceOf(res), saleId));
    },
  );
  router.post(
    "/sales/:saleId/returns",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { saleId } = zCounterSale.parse(req.params);
      const { staffId, ...input } = zCounterReturn.parse(req.body);
      res
        .status(201)
        .json(await returnAtCounter(deviceOf(res), saleId, input, staffId));
    },
  );

  router.post(
    "/sales/:saleId/details",
    access("device"),
    requireDevice,
    async (req, res) => {
      const { saleId } = zCounterSale.parse(req.params);
      const { staffId, ...input } = zCounterAttach.parse(req.body);
      await attachAtCounter(deviceOf(res), saleId, input, staffId);
      res.status(204).end();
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

  // Selling in a browser: what can be sold, what it comes to, and the sale.
  const SELL = access("sale.create");
  router.get(`${sales}/sellable`, SELL, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zSellable.parse(req.query);
    res.json(await sellable(personOf(res), businessId, filter));
  });
  router.post(`${sales}/quote`, SELL, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const basket = zWebQuote.parse(req.body);
    res.json(await quoteWebSale(personOf(res), businessId, basket));
  });
  router.post(sales, SELL, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const sale = zWebSale.parse(req.body);
    res.status(201).json(await sellOnWeb(personOf(res), businessId, sale));
  });
  router.post(
    `${sales}/:saleId/cancel`,
    access("sale.collect_digital"),
    requirePerson,
    async (req, res) => {
      const { businessId, saleId } = zSale.parse(req.params);
      await cancelWebSale(personOf(res), businessId, saleId);
      res.status(204).end();
    },
  );

  router.get(`${sales}/:saleId`, VIEW, requirePerson, async (req, res) => {
    const { businessId, saleId } = zSale.parse(req.params);
    res.json(await getSale(personOf(res), businessId, saleId));
  });

  router.post(
    `${sales}/:saleId/returns`,
    access("sale.return_within_limit"),
    requirePerson,
    async (req, res) => {
      const { businessId, saleId } = zSale.parse(req.params);
      const input = zReturnInput.parse(req.body);
      res
        .status(201)
        .json(await returnByMember(personOf(res), businessId, saleId, input));
    },
  );

  router.post(
    `${sales}/:saleId/details`,
    access("sale.attach_details"),
    requirePerson,
    async (req, res) => {
      const { businessId, saleId } = zSale.parse(req.params);
      const input = zAttachInput.parse(req.body);
      await attachByMember(personOf(res), businessId, saleId, input);
      res.status(204).end();
    },
  );

  // Whether receipts are texted, and the line at the foot of each (design 7.19).
  const settings = "/businesses/:businessId/receipt-settings";
  const SETTINGS = access("settings.business");
  router.get(settings, SETTINGS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await receiptSettings(personOf(res), businessId));
  });
  router.put(settings, SETTINGS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zReceiptSettings.parse(req.body);
    res.json(await saveReceiptSettings(personOf(res), businessId, input));
  });

  // A receipt is public by its random token (design 7.19).
  router.get("/receipts/:token", access("public"), async (req, res) => {
    const { token } = zReceipt.parse(req.params);
    res.json(await receiptByToken(token));
  });

  return router;
}
