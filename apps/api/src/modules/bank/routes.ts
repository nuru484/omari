import {
  type BankSession,
  zBankAuthorise,
  zBankExport,
  zBankReportQuery,
  zConsoleSignIn,
  zId,
  zOperatorSetup,
  zSuppliedTitle,
} from "@omari/core";
import express, { type CookieOptions, Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { env } from "../../platform/config";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { MAX_DOCUMENT_BYTES } from "../verification";
import { authorisedBusinesses, businessForBank } from "./access";
import {
  authoriseBank,
  bankAccess,
  bankReads,
  endBankAccess,
} from "./authorisations.usecase";
import {
  documentForBank,
  removeSuppliedDocument,
  suppliedDocuments,
  supplyDocument,
} from "./documents.usecase";
import { bankReport, exportBankReport } from "./report.usecase";
import {
  BANK_COOKIE,
  bankCookieOf,
  bankUserOf,
  requireBankUser,
} from "./bank-user";
import {
  BANK_SESSION_TTL_MS,
  bankSignIn,
  bankSignOut,
  setUpBankUser,
} from "./sign-in.usecase";

// Host-only and strict: the bank's pages are their own host, and their
// cookie is never sent from a link on another site (design 3.5).
const COOKIE: CookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "strict",
  secure: env.NODE_ENV === "production",
};

const zBusiness = z.strictObject({ businessId: zId });

/**
 * Bank assessment access (design 7.28): the bank realm's own API under
 * /bank, and the owner's say over it under their business.
 */
export function bankRoutes(): Router {
  const router = Router();

  // A bank user signs in as an operator does, and holds a password to the
  // same rule: what they read is other people's businesses.
  router.post("/bank/auth/sign-in", access("public"), async (req, res) => {
    const result = await bankSignIn(zConsoleSignIn.parse(req.body));
    if (result.step !== "DONE") {
      res.json(result);
      return;
    }
    const { sessionToken, ...body } = result;
    res.cookie(BANK_COOKIE, sessionToken, {
      ...COOKIE,
      maxAge: BANK_SESSION_TTL_MS,
    });
    res.json(body);
  });

  router.post("/bank/auth/setup", access("public"), async (req, res) => {
    await setUpBankUser(zOperatorSetup.parse(req.body));
    res.status(204).end();
  });

  router.post("/bank/auth/sign-out", access("public"), async (req, res) => {
    await bankSignOut(bankCookieOf(req));
    res.clearCookie(BANK_COOKIE, COOKIE);
    res.status(204).end();
  });

  router.get("/bank/auth/me", access("bank"), requireBankUser, (_req, res) => {
    const { bank, csrfToken, email, id, name } = bankUserOf(res);
    const body: BankSession = { csrfToken, user: { bank, email, id, name } };
    res.json(body);
  });

  // What a bank may read: the businesses that authorise it, and no other.
  router.get(
    "/bank/businesses",
    access("bank"),
    requireBankUser,
    async (_req, res) => {
      res.json({ businesses: await authorisedBusinesses(bankUserOf(res)) });
    },
  );
  router.get(
    "/bank/businesses/:businessId",
    access("bank"),
    requireBankUser,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res.json(await businessForBank(bankUserOf(res), businessId));
    },
  );

  router.get(
    "/bank/businesses/:businessId/report",
    access("bank"),
    requireBankUser,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { reference } = zBankReportQuery.parse(req.query);
      res.json(await bankReport(bankUserOf(res), businessId, reference));
    },
  );
  // A copy to take away: said first, so it is on record before it is handed over.
  router.post(
    "/bank/businesses/:businessId/report/export",
    access("bank"),
    requireBankUser,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res.json(
        await exportBankReport(
          bankUserOf(res),
          businessId,
          zBankExport.parse(req.body),
        ),
      );
    },
  );

  router.get(
    "/bank/businesses/:businessId/documents/:documentId",
    access("bank"),
    requireBankUser,
    async (req, res) => {
      const { businessId, documentId } = z
        .strictObject({ businessId: zId, documentId: zId })
        .parse(req.params);
      const file = await documentForBank(
        bankUserOf(res),
        businessId,
        documentId,
      );
      // The business's own paper: never cached, never guessed at. A photo
      // is sandboxed outright; a PDF opens in the browser's own viewer,
      // which a sandbox would stop.
      res
        .set({
          "Cache-Control": "no-store",
          "Content-Disposition": "inline",
          "Content-Type": file.contentType,
          "X-Content-Type-Options": "nosniff",
          ...(file.contentType === "application/pdf"
            ? {}
            : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
        })
        .send(file.bytes);
    },
  );

  // The owner's side (design 7.28): who may see the business's records.
  const bankAccessPath = "/businesses/:businessId/bank-access";
  const AUTHORISE = access("bank.authorise");
  router.get(bankAccessPath, AUTHORISE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await bankAccess(personOf(res), businessId));
  });
  // Authorising needs a code confirmed in the last five minutes.
  router.post(
    bankAccessPath,
    AUTHORISE,
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res
        .status(201)
        .json(
          await authoriseBank(
            personOf(res),
            businessId,
            zBankAuthorise.parse(req.body),
          ),
        );
    },
  );
  router.get(
    `${bankAccessPath}/reads`,
    AUTHORISE,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { after } = z
        .strictObject({ after: zId.optional() })
        .parse(req.query);
      res.json(await bankReads(personOf(res), businessId, after));
    },
  );
  // Ending needs no code: stopping must be easy.
  router.post(
    `${bankAccessPath}/:id/end`,
    AUTHORISE,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = z
        .strictObject({ businessId: zId, id: zId })
        .parse(req.params);
      await endBankAccess(personOf(res), businessId, id);
      res.status(204).end();
    },
  );

  // Documents the business supplies to its banks itself.
  const documents = "/businesses/:businessId/bank-documents";
  router.get(documents, AUTHORISE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json({
      documents: await suppliedDocuments(personOf(res), businessId),
    });
  });
  // The body is the file itself. Its declared type is ignored: the use case
  // reads what it is from its bytes.
  router.put(
    documents,
    AUTHORISE,
    requirePerson,
    express.raw({ limit: MAX_DOCUMENT_BYTES, type: () => true }),
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { title } = z
        .strictObject({ title: zSuppliedTitle })
        .parse(req.query);
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res
        .status(201)
        .json(await supplyDocument(personOf(res), businessId, title, bytes));
    },
  );
  router.post(
    `${documents}/:id/remove`,
    AUTHORISE,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = z
        .strictObject({ businessId: zId, id: zId })
        .parse(req.params);
      await removeSuppliedDocument(personOf(res), businessId, id);
      res.status(204).end();
    },
  );

  return router;
}
