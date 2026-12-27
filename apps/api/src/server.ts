import * as Sentry from "@sentry/node";

import { createApp } from "./app";
import { env } from "./platform/config";
import { appDb, opsDb } from "./platform/db";
import { closeQueues, noteUse } from "./platform/jobs";
import { logger, reportError } from "./platform/logging";
import { closeRateLimits } from "./platform/rate-limit";
import { mountRoutes } from "./routes";

let stopping = false;

const withTimeout = <T>(work: Promise<T>, ms: number) =>
  Promise.race([
    work,
    new Promise<never>((_, reject) =>
      setTimeout(() => {
        reject(new Error("timed out"));
      }, ms),
    ),
  ]);

const app = createApp({
  mount: (routes) => {
    routes.use("/v1", noteUse);
    mountRoutes(routes);
  },
  ready: async () => {
    if (stopping) return false;
    await withTimeout(appDb.$queryRaw`SELECT 1`, 2_000);
    return true;
  },
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "api listening");
});
// The web and the proxy keep connections open to use again, up to 90 seconds.
// Node's own five would close one just as they do, and that request fails for
// no reason anyone can see: whoever is in front lets go first.
server.keepAliveTimeout = 95_000;
server.headersTimeout = 100_000;

/** Stops taking connections, lets requests in flight finish, then closes the pools. */
function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "api stopping");
  setTimeout(() => {
    logger.error("api did not stop in time");
    process.exit(1);
  }, 25_000).unref();
  server.close((error) => {
    if (error) reportError(error);
    void Promise.allSettled([
      appDb.$disconnect(),
      opsDb.$disconnect(),
      closeRateLimits(),
      closeQueues(),
      Sentry.close(2_000),
    ]).then(() => process.exit(error ? 1 : 0));
  });
  server.closeIdleConnections();
}

process.on("SIGTERM", () => {
  stop("SIGTERM");
});
process.on("SIGINT", () => {
  stop("SIGINT");
});
