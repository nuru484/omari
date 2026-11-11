import { Router } from "express";
import { access } from "../../platform/access";

/**
 * What an installed app must know before it has a session: the oldest
 * version the API still serves (design 3.8), below which the app stops new
 * digital sales and asks for an update but still pushes its queue; and the
 * number its Help says to call, so that it can change without a new build.
 */
export function releaseRoutes(config: {
  minimumAppVersion: string;
  supportPhone?: string | undefined;
}): Router {
  const router = Router();
  router.get("/app-config", access("public"), (_req, res) => {
    res.json({
      minimumAppVersion: config.minimumAppVersion,
      supportPhone: config.supportPhone ?? null,
    });
  });
  return router;
}
