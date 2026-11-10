import { type Express, Router } from "express";

import { businessRoutes } from "./modules/businesses";
import { identityRoutes } from "./modules/identity";
import { paymentRoutes } from "./modules/payments";
import { releaseRoutes } from "./modules/release/routes";
import { salesRoutes } from "./modules/sales";
import { syncRoutes } from "./modules/sync/routes";
import { verificationRoutes } from "./modules/verification";
import { env } from "./platform/config";

/** Every route the API serves, under /v1 (design 3.8). */
export function mountRoutes(app: Express): void {
  const v1 = Router();
  v1.use(releaseRoutes({ minimumAppVersion: env.MIN_APP_VERSION }));
  v1.use(identityRoutes());
  v1.use(businessRoutes());
  v1.use(verificationRoutes());
  v1.use(syncRoutes());
  v1.use(salesRoutes({ minimumAppVersion: env.MIN_APP_VERSION }));
  v1.use(paymentRoutes());
  app.use("/v1", v1);
}
