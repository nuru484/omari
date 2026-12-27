import { zId, zInvoiceInput, zInvoicePayment, zInvoiceVoid } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import {
  declineQuote,
  deleteInvoice,
  invoiceFromQuote,
  issueInvoice,
  listInvoices,
  payInvoice,
  readInvoice,
  saveInvoice,
  voidInvoice,
} from "./invoices.usecase";
import { invoiceByToken, payByToken } from "./public.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zOne = z.strictObject({ businessId: zId, id: zId });
const zToken = z.strictObject({ token: z.string().regex(/^[0-9A-Za-z]{22}$/) });
const zFilter = z.strictObject({
  after: zId.optional(),
  customerId: zId.optional(),
  kind: z.enum(["INVOICE", "QUOTE"]).default("INVOICE"),
  search: z.string().trim().min(1).max(120).optional(),
  show: z.enum(["DRAFT", "OPEN", "OVERDUE", "PAID"]).optional(),
});

export function invoiceRoutes(): Router {
  const router = Router();
  const base = "/businesses/:businessId/invoices";
  const MANAGE = access("invoice.manage");

  router.get(base, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zFilter.parse(req.query);
    res.json(await listInvoices(personOf(res), businessId, filter));
  });
  // A draft is written whole each time, under the id its page made.
  router.put(base, MANAGE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zInvoiceInput.parse(req.body);
    res.json(await saveInvoice(personOf(res), businessId, input));
  });
  router.get(`${base}/:id`, MANAGE, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await readInvoice(personOf(res), businessId, id));
  });
  router.post(`${base}/:id/remove`, MANAGE, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    await deleteInvoice(personOf(res), businessId, id);
    res.status(204).end();
  });
  for (const [path, run] of [
    ["issue", issueInvoice],
    ["decline", declineQuote],
    ["invoice", invoiceFromQuote],
  ] as const)
    router.post(
      `${base}/:id/${path}`,
      MANAGE,
      requirePerson,
      async (req, res) => {
        const { businessId, id } = zOne.parse(req.params);
        res.json(await run(personOf(res), businessId, id));
      },
    );
  router.post(
    `${base}/:id/payments`,
    MANAGE,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const payment = zInvoicePayment.parse(req.body);
      res
        .status(201)
        .json(await payInvoice(personOf(res), businessId, id, payment));
    },
  );
  router.post(`${base}/:id/void`, MANAGE, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    const input = zInvoiceVoid.parse(req.body);
    res.json(await voidInvoice(personOf(res), businessId, id, input));
  });

  // Public by its random token, as a receipt is.
  router.get("/invoices/:token", access("public"), async (req, res) => {
    const { token } = zToken.parse(req.params);
    res.json(await invoiceByToken(token));
  });
  router.post("/invoices/:token/pay", access("public"), async (req, res) => {
    const { token } = zToken.parse(req.params);
    res.status(201).json(await payByToken(token));
  });
  return router;
}
