import express, { type Express } from "express";

import { clientAddress } from "./platform/client-address";
import { env } from "./platform/config";
import { errorHandler, notFound } from "./platform/errors";
import { requestContext } from "./platform/logging";
import { pageLimit } from "./platform/page-size";

/** A webhook request, with the body exactly as it arrived. */
export interface RawBodyRequest {
  rawBody?: Buffer;
}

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
  app.use(clientAddress(env.WEB_PROXY_KEY));
  app.use(requestContext);
  app.use(pageLimit);
  // What the API answers is what its type says, never guessed at by a browser.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/ready", async (_req, res) => {
    const ok = await ready().catch(() => false);
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "unavailable" });
  });
  app.use(
    express.json({
      limit: "100kb",
      // A provider or a USSD gateway signs the bytes it sent, so their
      // routes keep them (design 7.11, 7.14).
      verify: (req, _res, body) => {
        if (
          req.url?.startsWith("/v1/webhooks/") ||
          req.url?.startsWith("/v1/ussd/")
        )
          (req as RawBodyRequest).rawBody = body;
      },
    }),
  );
  mount?.(app);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
