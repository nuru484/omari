import { type Express, Router } from "express";

import { releaseRoutes } from "./modules/release/routes";
import { syncRoutes } from "./modules/sync/routes";
import { env } from "./platform/config";

/** Every route the API serves, under /v1 (design 3.8). */
export function mountRoutes(app: Express): void {
  const v1 = Router();
  v1.use(releaseRoutes({ minimumAppVersion: env.MIN_APP_VERSION }));
  v1.use(syncRoutes());
  app.use("/v1", v1);
}
