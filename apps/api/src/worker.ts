import * as Sentry from "@sentry/node";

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
  giveUpStatementFile,
  makeStatementFile,
  recomputeRollups,
  ROLLUP_EVENTS,
  sweepStatementFiles,
  zStatementFileJob,
} from "./modules/reports";
import {
  NOTIFY_EVENTS,
  notifyFromEvent,
  sweepNotifications,
} from "./modules/notifications";
import { cycleSubscriptions, grantAllowances } from "./modules/plans";
import { checkLedger } from "./modules/stock";
import { dispatchUssdCharges } from "./modules/ussd";
import { appDb, opsDb } from "./platform/db";
import { sweepIdempotency } from "./platform/idempotency";
import {
  closeQueues,
  queue,
  type Schedule,
  startWorker,
  writeSchedules,
} from "./platform/jobs";
import { logger } from "./platform/logging";
import { checkOutboxLag, relayOutbox, routeEvent } from "./platform/outbox";
import { sweepRetention } from "./platform/retention";
import { markInUse } from "./platform/wake";

let stopping = false;

/** A long send keeps its pace to the end, with nobody there but the worker. */
async function inUseIf<T extends { sent: number }>(done: T): Promise<T> {
  if (done.sent > 0) await markInUse();
  return done;
}

const workers = [
  startWorker("maintenance", {
    "idempotency-sweep": async () => ({
      deleted: await sweepIdempotency(appDb),
    }),
    "identity-sweep": async () => ({ deleted: await sweepIdentity(appDb) }),
    // Sends the text messages businesses have queued, each once.
    "sms-send": async () => inUseIf(await sendQueuedSms()),
    // Hands the next recipients of each message to customers over to be sent.
    "campaign-send": async () => inUseIf(await sendCampaigns()),
    // Each plan's monthly SMS credits, once a month a business.
    "sms-allowance": async () => ({ given: await grantAllowances() }),
    // Trials, invoices, paid time and grace running out (design 7.25).
    "subscription-cycle": () => cycleSubscriptions(),
    // INV-11: every credit balance against the sum of its entries.
    "credit-check": async () => ({ mismatches: await checkCredit(opsDb) }),
    // INV-4: every position against the sum of its movements.
    "ledger-check": async () => ({ mismatches: await checkLedger(opsDb) }),
    // Publishes every event waiting, then says how far behind what is left is.
    "outbox-relay": async () => {
      for (;;) {
        const { published, skipped } = await relayOutbox(
          opsDb,
          (name, jobName, payload, jobId) =>
            queue(name).add(jobName, payload, {
              // The event is marked sent once queued: nothing else asks again.
              attempts: 5,
              backoff: { delay: 5_000, type: "exponential" },
              jobId,
            }),
        );
        // What failed waits for its own next try.
        if (published + skipped === 0) break;
      }
      return { lagMs: await checkOutboxLag(opsDb) };
    },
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
    notify: async (job) => ({
      made: await notifyFromEvent(
        job.data as Parameters<typeof notifyFromEvent>[0],
      ),
    }),
    "notification-sweep": async () => ({
      deleted: await sweepNotifications(),
    }),
    // What is no longer kept (design Appendix B).
    retention: () => sweepRetention(),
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
    "statement-file-sweep": async () => ({
      dropped: await sweepStatementFiles(),
    }),
  }),
  startWorker(
    "files",
    {
      // A statement's PDF or Excel file, of up to a year.
      "statement-file": (job) =>
        makeStatementFile(zStatementFileJob.parse(job.data)),
    },
    {
      onLost: (job) => giveUpStatementFile(zStatementFileJob.parse(job.data)),
      side: 2,
    },
  ),
];

const HOURLY = "0 * * * *";
// The small hours of Accra.
const NIGHTLY = "0 2 * * *";
const every = (job: string, ms: number): Schedule => ({
  every: ms,
  id: job,
  job,
  queue: "maintenance",
});
const at = (job: string, cron: string): Schedule => ({
  cron,
  id: job,
  job,
  queue: "maintenance",
});

await writeSchedules([
  // Short, so a customer who said yes is not left looking at a quiet phone.
  every("ussd-dispatch", 3_000),
  every("sms-send", 5_000),
  every("campaign-send", 5_000),
  every("payment-sweep", 15_000),
  // A late sale changes its day's figures within a job's turn.
  every("rollup-recompute", 30_000),
  // Each write asks for this itself; the timer is for what that missed.
  every("outbox-relay", 60_000),
  every("settlement-accounts", 60_000),
  every("watch", 300_000),
  at("idempotency-sweep", HOURLY),
  at("identity-sweep", HOURLY),
  at("statement-file-sweep", HOURLY),
  // A new month, or a newly approved business, within the hour.
  at("notification-sweep", HOURLY),
  at("sms-allowance", HOURLY),
  at("subscription-cycle", HOURLY),
  at("credit-check", NIGHTLY),
  at("ledger-check", NIGHTLY),
  at("reconciliation", NIGHTLY),
  at("retention", NIGHTLY),
  at("rollup-check", NIGHTLY),
]);

// The events that change a day's figures go to the job that marks the day.
for (const type of ROLLUP_EVENTS)
  routeEvent(type, "maintenance", "rollup-dirty");

// The events someone is told about go to the job that tells them.
for (const type of NOTIFY_EVENTS) routeEvent(type, "maintenance", "notify");

logger.info("worker started");

async function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "worker stopping");
  setTimeout(() => {
    logger.error("worker did not stop in time");
    process.exit(1);
  }, 25_000).unref();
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
