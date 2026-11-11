import {
  zId,
  zProductTax,
  zTaxCategory,
  zTaxCategoryName,
  zTaxRule,
  zTaxRuleEnd,
  zTaxSettings,
} from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import {
  addTaxRule,
  endTaxRule,
  productTax,
  removeTaxRule,
  saveTaxCategory,
  saveTaxSettings,
  setProductTax,
  taxSettings,
} from "./tax.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zOne = z.strictObject({ businessId: zId, id: zId });

export function taxRoutes(): Router {
  const router = Router();
  const SETTINGS = access("settings.business");
  const tax = "/businesses/:businessId/tax";

  router.get(tax, SETTINGS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await taxSettings(personOf(res), businessId));
  });
  router.put(tax, SETTINGS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zTaxSettings.parse(req.body);
    res.json(await saveTaxSettings(personOf(res), businessId, input));
  });

  router.post(`${tax}/rules`, SETTINGS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    await addTaxRule(personOf(res), businessId, zTaxRule.parse(req.body));
    res.status(201).end();
  });
  router.post(
    `${tax}/rules/:id/end`,
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const { effectiveTo } = zTaxRuleEnd.parse(req.body);
      await endTaxRule(personOf(res), businessId, id, effectiveTo);
      res.status(200).end();
    },
  );
  router.post(
    `${tax}/rules/:id/remove`,
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      await removeTaxRule(personOf(res), businessId, id);
      res.status(204).end();
    },
  );

  router.post(
    `${tax}/categories`,
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zTaxCategory.parse(req.body);
      await saveTaxCategory(personOf(res), businessId, input, true);
      res.status(201).end();
    },
  );
  router.put(
    `${tax}/categories/:id`,
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const { name } = zTaxCategoryName.parse(req.body);
      await saveTaxCategory(personOf(res), businessId, { id, name }, false);
      res.status(200).end();
    },
  );

  router.get(
    "/businesses/:businessId/products/:id/tax-category",
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      res.json(await productTax(personOf(res), businessId, id));
    },
  );
  router.put(
    "/businesses/:businessId/products/:id/tax-category",
    SETTINGS,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const { categoryId } = zProductTax.parse(req.body);
      await setProductTax(personOf(res), businessId, id, categoryId);
      res.status(204).end();
    },
  );

  return router;
}
