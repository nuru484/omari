import { Router } from "express";
import { access } from "../../platform/access";

/**
 * What an installed app must know before it has a session: the oldest
 * version the API still serves (design 3.8). Below it the app stops new
 * digital sales and asks for an update, but still pushes its queue.
 */
export function releaseRoutes(config: { minimumAppVersion: string }): Router {
  const router = Router();
  router.get("/app-config", access("public"), (_req, res) => {
    res.json({ minimumAppVersion: config.minimumAppVersion });
  });
  return router;
}
