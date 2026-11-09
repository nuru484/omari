import express, { type Express } from "express";

import { env } from "./platform/config";
import { errorHandler, notFound } from "./platform/errors";
import { requestContext } from "./platform/logging";

export interface AppOptions {
  /** Mounts the API's routes; tests mount their own. */
  mount?: (app: Express) => void;
  /** Whether the process can serve: false while shutting down or a dependency is down. */
  ready: () => Promise<boolean>;
}

export function createApp({ mount, ready }: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(requestContext);
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/ready", async (_req, res) => {
    const ok = await ready().catch(() => false);
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "unavailable" });
  });
  app.use(express.json({ limit: "100kb" }));
  mount?.(app);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
