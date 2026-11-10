import { AppError, LEGAL_KINDS } from "@omari/core";
import { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { currentLegal } from "./legal";

const zKind = z.strictObject({
  kind: z
    .string()
    .transform((text) => text.toUpperCase())
    .pipe(z.enum(LEGAL_KINDS)),
});

export function legalRoutes(): Router {
  const router = Router();

  // Anyone may read the terms and the privacy notice: the app before
  // signing up, the web pages, a customer on the payment page.
  router.get("/legal/:kind", access("public"), async (req, res) => {
    const { kind } = zKind.parse(req.params);
    const document = await currentLegal(kind);
    if (!document) throw new AppError("NOT_FOUND", `no ${kind} published`);
    res.set("Cache-Control", "public, max-age=60").json(document);
  });

  return router;
}
