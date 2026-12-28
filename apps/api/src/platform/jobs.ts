import type { RequestHandler } from "express";

import { type Job, Queue, UnrecoverableError, Worker } from "bullmq";

import { env } from "./config";
import { logger, reportError, withContext } from "./logging";
import { markInUse, mayRun } from "./wake";

/** Retry policy per queue (design 5.4). A queue is added when its first consumer arrives. */
export const QUEUES = {
  // Long work someone waits for: apart, so it never holds up a payment.
  files: { attempts: 2, backoff: { delay: 5_000, type: "exponential" } },
  maintenance: { attempts: 1, backoff: { delay: 5_000, type: "exponential" } },
} as const satisfies Record<
  string,
  {
    attempts: number;
    backoff: { delay: number; type: "exponential" | "fixed" };
  }
>;

export type QueueName = keyof typeof QUEUES;

const connection = { url: env.REDIS_URL };
const queues = new Map<QueueName, Queue>();

export function queue(name: QueueName): Queue {
  let held = queues.get(name);
  if (!held) {
    held = new Queue(name, {
      connection,
      defaultJobOptions: {
        ...QUEUES[name],
        removeOnComplete: { age: 24 * 3600, count: 1000 },
        // The failed set is the dead letter: kept for a month to inspect and retry.
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    });
    held.on("error", (error) => {
      logger.warn({ err: error, queue: name }, "queue error");
    });
    queues.set(name, held);
  }
  return held;
}

export const closeQueues = async (): Promise<void> => {
  await Promise.all([...queues.values()].map((held) => held.close()));
  queues.clear();
};

/** What a job on an `every` schedule carries. */
interface Paced {
  paced?: true;
}

export type Handler = (job: Job) => Promise<unknown>;

/** Runs a queue's jobs. A job that fails its last try is reported as dead-lettered. */
export function startWorker(
  name: QueueName,
  handlers: Record<string, Handler>,
  options: {
    /** Told of a job whose last try has failed. */
    onLost?: (job: Job) => Promise<unknown>;
    /** Jobs run side by side. */
    side?: number;
  } = {},
): Worker {
  const worker = new Worker(
    name,
    async (job) => {
      const handler = handlers[job.name];
      if (!handler)
        throw new UnrecoverableError(`No handler for job ${job.name}`);
      if ((job.data as Paced).paced && !(await mayRun(job.name))) return null;
      return withContext({ requestId: `job:${job.id ?? job.name}` }, () =>
        handler(job),
      );
    },
    { concurrency: options.side ?? 1, connection },
  );
  worker.on("failed", (job, error) => {
    const details = {
      attempts: job?.attemptsMade,
      job: job?.name,
      jobId: job?.id,
      queue: name,
    };
    const last =
      !job ||
      error instanceof UnrecoverableError ||
      job.attemptsMade >= (job.opts.attempts ?? 1);
    if (last) {
      reportError(error, details, "job dead-lettered");
      if (job)
        options.onLost?.(job).catch((lost: unknown) => {
          reportError(lost, details, "lost job not said");
        });
    } else logger.warn({ ...details, err: error }, "job failed, will retry");
  });
  worker.on("error", (error) => {
    reportError(error, { queue: name }, "worker error");
  });
  return worker;
}

let signalling: Promise<unknown> | undefined;

/**
 * Asks the worker to publish the events just written, a second from now:
 * one job for every write in that second. Never fails its caller: the
 * relay also runs by itself each minute while Omari is in use.
 */
export const signalRelay = (): Promise<unknown> =>
  (signalling ??= queue("maintenance")
    .add(
      "outbox-relay",
      {},
      {
        // The window closes before the job starts, so a write it would miss asks for the next.
        deduplication: { id: "outbox-relay", ttl: 900 },
        delay: 1_000,
        removeOnComplete: true,
      },
    )
    .catch((error: unknown) => {
      logger.warn({ err: error }, "outbox relay not signalled");
    })
    .finally(() => {
      signalling = undefined;
    }));

/** Notes each request, and has what a write leaves behind picked up once it is answered. */
export const noteUse: RequestHandler = (req, res, next) => {
  void markInUse();
  if (req.method !== "GET") res.on("close", () => void signalRelay());
  next();
};

/**
 * A repeating job. `every` is for one that looks for work: it keeps its
 * pace while Omari is in use and runs once an hour otherwise (wake.ts).
 * `cron` is for one that must run at its time whoever is there, read in
 * Accra's time; such jobs share their minute, so they wake the database
 * once between them.
 */
export type Schedule = { id: string; job: string; queue: QueueName } & (
  { cron: string } | { every: number }
);

/**
 * Writes the repeating jobs at worker start. Idempotent, so every worker may
 * run it, and a schedule no longer declared is removed.
 */
export async function writeSchedules(
  schedules: readonly Schedule[],
): Promise<void> {
  for (const s of schedules)
    await queue(s.queue).upsertJobScheduler(
      s.id,
      "cron" in s
        ? { pattern: s.cron, tz: "Africa/Accra" }
        : { every: s.every },
      {
        data: ("cron" in s ? {} : { paced: true }) satisfies Paced,
        name: s.job,
      },
    );
  const declared = new Set(schedules.map((s) => `${s.queue}/${s.id}`));
  for (const name of Object.keys(QUEUES) as QueueName[])
    for (const existing of await queue(name).getJobSchedulers())
      if (!declared.has(`${name}/${existing.key}`))
        await queue(name).removeJobScheduler(existing.key);
}
