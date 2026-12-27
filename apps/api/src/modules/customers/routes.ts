import {
  AppError,
  zConsentRecord,
  zCreditAfter,
  zCreditBookFilter,
  zCreditPayment,
  zCreditTerms,
  zCreditWriteOff,
  zCustomerEdit,
  zCustomerErase,
  zCustomerFilter,
  zCustomerImport,
  zCustomerInput,
  zCustomerNote,
  zId,
  zStopAction,
} from "@omari/core";
import express, { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { setConsent, stopMessages, stopView } from "./consent.usecase";
import {
  creditAccount,
  creditBook,
  setCreditTerms,
  takeCreditPayment,
  writeOffCredit,
} from "./credit.usecase";
import { createCustomer, listCustomers } from "./customers.usecase";
import {
  editCustomer,
  exportCustomers,
  forgetCustomer,
  getCustomer,
  customerTemplate,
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
  router.get(
    `${base}/credit-book`,
    access("customer.view"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { show } = zCreditBookFilter.parse(req.query);
      res.json(await creditBook(personOf(res), businessId, show));
    },
  );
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
  router.get(
    `${base}/import/template`,
    access("customer.import"),
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res
        .type("text/csv")
        .attachment("omari-customers.csv")
        .send(await customerTemplate(personOf(res), businessId));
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
  router.get(
    `${base}/:customerId/credit`,
    access("customer.view"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const { after } = zCreditAfter.parse(req.query);
      res.json(
        await creditAccount(personOf(res), businessId, customerId, after),
      );
    },
  );
  router.post(
    `${base}/:customerId/payments`,
    access("credit.collect"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const payment = zCreditPayment.parse(req.body);
      res
        .status(201)
        .json(
          await takeCreditPayment(
            personOf(res),
            businessId,
            customerId,
            payment,
          ),
        );
    },
  );
  router.post(
    `${base}/:customerId/write-off`,
    access("credit.write_off"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const input = zCreditWriteOff.parse(req.body);
      res.json(
        await writeOffCredit(personOf(res), businessId, customerId, input),
      );
    },
  );
  router.put(
    `${base}/:customerId/credit-terms`,
    access("credit.terms"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const terms = zCreditTerms.parse(req.body);
      res.json(
        await setCreditTerms(personOf(res), businessId, customerId, terms),
      );
    },
  );
  router.post(
    `${base}/:customerId/consent`,
    access("customer.create"),
    requirePerson,
    async (req, res) => {
      const { businessId, customerId } = zCustomer.parse(req.params);
      const record = zConsentRecord.parse(req.body);
      res.json(await setConsent(personOf(res), businessId, customerId, record));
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

  // A customer's own stop link (design 7.18): no account, only the token
  // their messages carry. Reading it changes nothing; stopping is a POST,
  // so a link that is only looked at, or fetched by a scanner, stops nothing.
  const zStop = z.strictObject({
    token: z.string().regex(/^[0-9A-Za-z]{22}$/),
  });
  router.get("/stop/:token", access("public"), async (req, res) => {
    const { token } = zStop.parse(req.params);
    const view = await stopView(token);
    if (!view) throw new AppError("NOT_FOUND", "unknown stop link");
    res.set("Cache-Control", "no-store").json(view);
  });
  router.post("/stop/:token", access("public"), async (req, res) => {
    const { token } = zStop.parse(req.params);
    const { action } = zStopAction.parse(req.body);
    const view = await stopMessages(token, action);
    if (!view) throw new AppError("NOT_FOUND", "unknown stop link");
    res.set("Cache-Control", "no-store").json(view);
  });

  return router;
}
