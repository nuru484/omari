import {
  zCustomerEdit,
  zCustomerErase,
  zCustomerFilter,
  zCustomerImport,
  zCustomerInput,
  zCustomerNote,
  zId,
} from "@omari/core";
import express, { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { createCustomer, listCustomers } from "./customers.usecase";
import {
  editCustomer,
  exportCustomers,
  forgetCustomer,
  getCustomer,
  importCustomers,
  noteCustomer,
} from "./records.usecase";

/** A megabyte holds a sheet of 5,000 customers with room to spare. */
const MAX_SHEET_BYTES = 1024 * 1024;
const zBusiness = z.strictObject({ businessId: zId });
const zCustomer = z.strictObject({ businessId: zId, customerId: zId });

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

  // Before the routes that take a customer's id, so these words are never read as one.
  router.post(
    `${base}/export`,
    access("customer.export"),
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res
        .type("text/csv")
        .set("Content-Disposition", 'attachment; filename="customers.csv"')
        .set("Cache-Control", "no-store")
        .send(await exportCustomers(personOf(res), businessId));
    },
  );
  // The body is the sheet itself, as text. A preview changes nothing.
  const sheet = express.text({ limit: MAX_SHEET_BYTES, type: () => true });
  for (const commit of [false, true])
    router.post(
      `${base}/import${commit ? "" : "/preview"}`,
      access("customer.import"),
      requirePerson,
      sheet,
      async (req, res) => {
        const { businessId } = zBusiness.parse(req.params);
        const { attested } = zCustomerImport.parse(req.query);
        const csv = typeof req.body === "string" ? req.body : "";
        res.json(
          await importCustomers(personOf(res), businessId, {
            attested: attested === "1",
            commit,
            csv,
          }),
        );
      },
    );

  router.get(
    `${base}/:customerId`,
    access("customer.view"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      res.json(await getCustomer(personOf(res), businessId, customerId));
    },
  );
  router.put(
    `${base}/:customerId`,
    access("customer.create"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const edit = zCustomerEdit.parse(req.body);
      res.json(await editCustomer(personOf(res), businessId, customerId, edit));
    },
  );
  router.post(
    `${base}/:customerId/notes`,
    access("customer.create"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const note = zCustomerNote.parse(req.body);
      res
        .status(201)
        .json(await noteCustomer(personOf(res), businessId, customerId, note));
    },
  );
  router.post(
    `${base}/:customerId/forget`,
    access("customer.erase"),
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const { reason } = zCustomerErase.parse(req.body);
      res.json(
        await forgetCustomer(personOf(res), businessId, customerId, reason),
      );
    },
  );

  return router;
}
