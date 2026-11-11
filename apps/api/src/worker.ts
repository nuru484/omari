import * as Sentry from "@sentry/node";
import { setTimeout as sleep } from "node:timers/promises";

import { sweepIdentity } from "./modules/identity";
import {
  activateDue,
  expireSales,
  reconcileNightly,
  reprocessEvents,
  retireFinished,
  sweepAttempts,
} from "./modules/payments";
import { watch } from "./modules/console";
import { checkCredit } from "./modules/customers";
import { sendCampaigns, sendQueuedSms } from "./modules/messaging";
import {
  checkRollups,
  dirtyFromEvent,
  recomputeRollups,
  ROLLUP_EVENTS,
} from "./modules/reports";
import { cycleSubscriptions, grantAllowances } from "./modules/plans";
import { checkLedger } from "./modules/stock";
import { dispatchUssdCharges } from "./modules/ussd";
import { appDb, opsDb } from "./platform/db";
import { sweepIdempotency } from "./platform/idempotency";
import {
  closeQueues,
  queue,
  startWorker,
  writeSchedules,
} from "./platform/jobs";
import { logger, reportError } from "./platform/logging";
import { checkOutboxLag, relayOutbox, routeEvent } from "./platform/outbox";

let stopping = false;

const workers = [
  startWorker("maintenance", {
    "idempotency-sweep": async () => ({
      deleted: await sweepIdempotency(appDb),
    }),
    "identity-sweep": async () => ({ deleted: await sweepIdentity(appDb) }),
    // Sends the text messages businesses have queued, each once.
    "sms-send": async () => sendQueuedSms(),
    // Hands the next recipients of each message to customers over to be sent.
    "campaign-send": async () => sendCampaigns(),
    // Each plan's monthly SMS credits, once a month a business.
    "sms-allowance": async () => ({ given: await grantAllowances() }),
    // Trials, invoices, paid time and grace running out (design 7.25).
    "subscription-cycle": () => cycleSubscriptions(),
    // INV-11: every credit balance against the sum of its entries.
    "credit-check": async () => ({ mismatches: await checkCredit(opsDb) }),
    // INV-4: every position against the sum of its movements.
    "ledger-check": async () => ({ mismatches: await checkLedger(opsDb) }),
    "outbox-lag": async () => ({ lagMs: await checkOutboxLag(opsDb) }),
    // The monitors of design 13.2 that nothing raises by itself.
    watch: () => watch(),
    // An event that changes a day's figures marks the day (design 5.5);
    // the next job works the marked days out again from source, and the
    // nightly one compares a sample of days with their source.
    "rollup-dirty": async (job) => ({
      day: await dirtyFromEvent(
        job.data as Parameters<typeof dirtyFromEvent>[0],
      ),
    }),
    "rollup-recompute": () => recomputeRollups(),
    "rollup-check": () => checkRollups(),
    // Asks providers about payments that are not final, and tries again
    // the events whose processing did not finish.
    "payment-sweep": async () => ({
      ...(await sweepAttempts()),
      events: await reprocessEvents(),
      // After the attempts: a sale is ended only once its payment has been
      // asked about.
      sales: await expireSales(),
    }),
    // Omari's payments against the provider's own records and payouts.
    reconciliation: () => reconcileNightly(),
    // Sends the payment prompts of USSD sessions that have closed.
    "ussd-dispatch": () => dispatchUssdCharges(),
    // Starts wallets whose wait is over, and retires the ones they replaced.
    "settlement-accounts": async () => ({
      ...(await activateDue()),
      retired: await retireFinished(),
    }),
  }),
];

await writeSchedules([
  { every: 60_000, id: "outbox-lag", job: "outbox-lag", queue: "maintenance" },
  { every: 300_000, id: "watch", job: "watch", queue: "maintenance" },
  {
    every: 15_000,
    id: "payment-sweep",
    job: "payment-sweep",
    queue: "maintenance",
  },
  // Short, so a customer who said yes is not left looking at a quiet phone.
  {
    every: 3_000,
    id: "ussd-dispatch",
    job: "ussd-dispatch",
    queue: "maintenance",
  },
  {
    every: 5_000,
    id: "sms-send",
    job: "sms-send",
    queue: "maintenance",
  },
  {
    every: 5_000,
    id: "campaign-send",
    job: "campaign-send",
    queue: "maintenance",
  },
  {
    every: 60_000,
    id: "settlement-accounts",
    job: "settlement-accounts",
    queue: "maintenance",
  },
  {
    every: 3_600_000,
    id: "identity-sweep",
    job: "identity-sweep",
    queue: "maintenance",
  },
  // Hourly: a new month, or a newly approved business, within the hour.
  {
    every: 3_600_000,
    id: "subscription-cycle",
    job: "subscription-cycle",
    queue: "maintenance",
  },
  {
    every: 3_600_000,
    id: "sms-allowance",
    job: "sms-allowance",
    queue: "maintenance",
  },
  // ponytail: every 24 hours from when the worker starts; pinned to the
  // small hours of Accra with a cron pattern at deployment (build plan 9.0).
  {
    every: 86_400_000,
    id: "reconciliation",
    job: "reconciliation",
    queue: "maintenance",
  },
  {
    every: 86_400_000,
    id: "ledger-check",
    job: "ledger-check",
    queue: "maintenance",
  },
  // Short: a late sale changes its day's figures within a job's turn.
  {
    every: 30_000,
    id: "rollup-recompute",
    job: "rollup-recompute",
    queue: "maintenance",
  },
  {
    every: 86_400_000,
    id: "rollup-check",
    job: "rollup-check",
    queue: "maintenance",
  },
  {
    every: 86_400_000,
    id: "credit-check",
    job: "credit-check",
    queue: "maintenance",
  },
  {
    every: 3_600_000,
    id: "idempotency-sweep",
    job: "idempotency-sweep",
    queue: "maintenance",
  },
]);

// The events that change a day's figures go to the job that marks the day.
for (const type of ROLLUP_EVENTS)
  routeEvent(type, "maintenance", "rollup-dirty");

/** Moves committed events to their queues; sleeps a second when there is nothing to move. */
async function relay() {
  while (!stopping) {
    const moved = await relayOutbox(opsDb, (name, jobName, payload, jobId) =>
      queue(name).add(jobName, payload, { jobId }),
    ).catch((error: unknown) => {
      reportError(error, {}, "outbox relay failed");
      return undefined;
    });
    if (!moved || moved.published + moved.skipped + moved.failed === 0)
      await sleep(1_000);
  }
}

const relaying = relay();
logger.info("worker started");

async function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "worker stopping");
  setTimeout(() => {
    logger.error("worker did not stop in time");
    process.exit(1);
  }, 25_000).unref();
  await relaying;
  await Promise.allSettled(workers.map((worker) => worker.close()));
  await Promise.allSettled([
    closeQueues(),
    appDb.$disconnect(),
    opsDb.$disconnect(),
    Sentry.close(2_000),
  ]);
  process.exit(0);
}

process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
