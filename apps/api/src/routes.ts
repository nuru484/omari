import { type Express, Router } from "express";

import { accountRoutes } from "./modules/account";
import { auditRoutes } from "./modules/audit";
import { businessRoutes } from "./modules/businesses";
import { catalogueRoutes } from "./modules/catalogue";
import { consoleRoutes } from "./modules/console";
import { customerRoutes } from "./modules/customers";
import { deviceRoutes } from "./modules/devices";
import { identityRoutes } from "./modules/identity";
import { legalRoutes } from "./modules/legal";
import { expenseRoutes } from "./modules/expenses";
import { messagingRoutes } from "./modules/messaging";
import { reportRoutes } from "./modules/reports";
import { taxRoutes } from "./modules/tax";
import { paymentRoutes } from "./modules/payments";
import { plansRoutes } from "./modules/plans";
import { invoiceRoutes } from "./modules/invoices";
import { releaseRoutes } from "./modules/release/routes";
import { salesRoutes } from "./modules/sales";
import { staffRoutes } from "./modules/staff";
import { stockRoutes } from "./modules/stock";
import { notificationRoutes } from "./modules/notifications";
import { supportRoutes } from "./modules/support";
import { syncRoutes } from "./modules/sync/routes";
import { ussdRoutes } from "./modules/ussd";
import { verificationRoutes } from "./modules/verification";
import { assertRoutesDeclared } from "./platform/access";
import { env } from "./platform/config";
import { limitOpenWrites } from "./platform/rate-limit";

/** Every route the API serves, under /v1 (design 3.8). */
export function mountRoutes(app: Express): void {
  const v1 = Router();
  v1.use(limitOpenWrites);
  v1.use(
    releaseRoutes({
      minimumAppVersion: env.MIN_APP_VERSION,
      supportPhone: env.SUPPORT_PHONE,
    }),
  );
  v1.use(identityRoutes());
  v1.use(businessRoutes());
  v1.use(accountRoutes());
  v1.use(legalRoutes());
  v1.use(auditRoutes());
  v1.use(catalogueRoutes());
  v1.use(stockRoutes());
  v1.use(customerRoutes());
  v1.use(invoiceRoutes());
  v1.use(messagingRoutes());
  v1.use(plansRoutes());
  v1.use(expenseRoutes());
  v1.use(taxRoutes());
  v1.use(reportRoutes());
  v1.use(verificationRoutes());
  v1.use(staffRoutes());
  v1.use(supportRoutes());
  v1.use(notificationRoutes());
  v1.use(deviceRoutes());
  v1.use(consoleRoutes());
  v1.use(syncRoutes());
  v1.use(salesRoutes({ minimumAppVersion: env.MIN_APP_VERSION }));
  v1.use(paymentRoutes());
  v1.use(ussdRoutes());
  // A route nobody declared access for stops the API from starting.
  assertRoutesDeclared(v1);
  app.use("/v1", v1);
}
