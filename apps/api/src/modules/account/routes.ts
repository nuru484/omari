import { Router } from "express";

import { access } from "../../platform/access";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { deleteAccount } from "./delete-account.usecase";

export function accountRoutes(): Router {
  const router = Router();

  // A POST, not a DELETE: it is confirmed by a fresh code and cannot be undone.
  router.post(
    "/me/delete",
    access("session"),
    requirePerson,
    requireStepUp,
    async (_req, res) => {
      await deleteAccount(personOf(res));
      res.status(204).end();
    },
  );

  return router;
}
