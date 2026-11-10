import { zCustomerFilter, zCustomerInput, zId } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import { createCustomer, listCustomers } from "./customers.usecase";

const zBusiness = z.strictObject({ businessId: zId });

/** Drops the keys a query left out, so an absent filter is absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

export function customerRoutes(): Router {
  const router = Router();
  const base = "/businesses/:businessId/customers";

  router.get(base, access("customer.view"), requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zCustomerFilter.parse(req.query));
    res.json(await listCustomers(personOf(res), businessId, filter));
  });

  router.post(
    base,
    access("customer.create"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zCustomerInput.parse(req.body);
      res
        .status(201)
        .json(await createCustomer(personOf(res), businessId, input));
    },
  );

  return router;
}
