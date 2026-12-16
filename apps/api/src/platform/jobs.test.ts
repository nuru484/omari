import { QueueEvents } from "bullmq";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  closeQueues,
  queue,
  signalRelay,
  startWorker,
  writeSchedules,
} from "./jobs";
import { reportError } from "./logging";
import { closeRateLimits, redisNow } from "./rate-limit";
import { IN_USE, markInUse, mayRun } from "./wake";

vi.mock("./logging", async (original) => ({
  ...(await original<typeof import("./logging")>()),
  reportError: vi.fn(),
}));

const HOUR = 3_600_000;
const TEN = Date.UTC(2026, 0, 5, 10);
const forgetUse = async () => {
  await (await redisNow()).del(IN_USE);
};

const events = new QueueEvents("maintenance", {
  connection: { url: process.env.REDIS_URL ?? "" },
});

beforeAll(async () => {
  await queue("maintenance").obliterate({ force: true });
  await events.waitUntilReady();
});
afterAll(async () => {
  await events.close();
  await closeQueues();
  await closeRateLimits();
});

describe("startWorker", () => {
  it("runs a job by name", async () => {
    const worker = startWorker("maintenance", {
      ping: () => Promise.resolve("pong"),
    });
    const job = await queue("maintenance").add("ping", {});
    expect(await job.waitUntilFinished(events, 5_000)).toBe("pong");
    await worker.close();
  });

  it("reports a job that fails its last try, and keeps it as the dead letter", async () => {
    const worker = startWorker("maintenance", {
      boom: () => Promise.reject(new Error("broke")),
    });
    const job = await queue("maintenance").add("boom", {});
    await expect(job.waitUntilFinished(events, 5_000)).rejects.toThrow("broke");
    await vi.waitFor(() => {
      expect(reportError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "broke" }),
        expect.objectContaining({ job: "boom", queue: "maintenance" }),
        "job dead-lettered",
      );
    });
    expect(await queue("maintenance").getJobState(job.id ?? "")).toBe("failed");
    await worker.close();
  });

  it("dead-letters a job nobody handles without retrying it", async () => {
    const worker = startWorker("maintenance", {});
    const job = await queue("maintenance").add("unknown", {}, { attempts: 3 });
    await expect(job.waitUntilFinished(events, 5_000)).rejects.toThrow(
      /No handler/,
    );
    expect(
      (await queue("maintenance").getJob(job.id ?? ""))?.attemptsMade,
    ).toBe(1);
    await worker.close();
  });
});

describe("writeSchedules", () => {
  it("writes the declared schedules and drops the rest", async () => {
    await writeSchedules([
      { every: 60_000, id: "a", job: "a", queue: "maintenance" },
      { every: 60_000, id: "b", job: "b", queue: "maintenance" },
    ]);
    await writeSchedules([
      { every: 30_000, id: "a", job: "a", queue: "maintenance" },
    ]);
    const held = await queue("maintenance").getJobSchedulers();
    expect(held.map((s) => [s.key, s.every])).toEqual([["a", 30_000]]);
  });

  it("keeps a job's pace only while Omari is in use, and a clock job's always", async () => {
    const ran = { clock: 0, paced: 0 };
    // A name of its own: the hour's turn is remembered between runs.
    const paced = `paced-${randomUUID()}`;
    const worker = startWorker("maintenance", {
      clock: () => Promise.resolve(ran.clock++),
      [paced]: () => Promise.resolve(ran.paced++),
    });
    await forgetUse();
    await writeSchedules([
      { every: 200, id: "paced", job: paced, queue: "maintenance" },
      {
        cron: "* * * * * *",
        id: "clock",
        job: "clock",
        queue: "maintenance",
      },
    ]);
    // Idle: the first firing of the hour runs, and the rest do nothing.
    await vi.waitFor(() => {
      expect(ran.clock).toBeGreaterThan(1);
    }, 5_000);
    expect(ran.paced).toBe(1);

    await markInUse();
    await vi.waitFor(() => {
      expect(ran.paced).toBeGreaterThan(3);
    }, 5_000);
    await writeSchedules([]);
    await worker.close();
    await forgetUse();
  });
});

describe("signalRelay", () => {
  it("asks for one relay after a burst of writes, and another for a later one", async () => {
    let relays = 0;
    const worker = startWorker("maintenance", {
      "outbox-relay": () => Promise.resolve(relays++),
    });
    for (let write = 0; write < 20; write++) await signalRelay();
    await vi.waitFor(() => {
      expect(relays).toBe(1);
    }, 5_000);
    await signalRelay();
    await vi.waitFor(() => {
      expect(relays).toBe(2);
    }, 5_000);
    await worker.close();
  });
});

describe("mayRun", () => {
  beforeEach(forgetUse);

  it("runs every firing while Omari is in use", async () => {
    const job = randomUUID();
    await markInUse();
    expect(await mayRun(job, TEN)).toBe(true);
    expect(await mayRun(job, TEN + 5_000)).toBe(true);
  });

  it("runs only the first firing of each hour while nobody is using it", async () => {
    const job = randomUUID();
    expect(await mayRun(job, TEN)).toBe(true);
    expect(await mayRun(job, TEN + 5_000)).toBe(false);
    expect(await mayRun(job, TEN + HOUR - 1)).toBe(false);
    expect(await mayRun(job, TEN + HOUR)).toBe(true);
    // Each job has its own turn in the hour.
    expect(await mayRun(randomUUID(), TEN + 5_000)).toBe(true);
  });

  it("keeps its pace again as soon as somebody is back", async () => {
    const job = randomUUID();
    await mayRun(job, TEN);
    expect(await mayRun(job, TEN + 5_000)).toBe(false);
    await markInUse();
    expect(await mayRun(job, TEN + 10_000)).toBe(true);
  });

  it("forgets the use by itself, twenty minutes on", async () => {
    await markInUse();
    const left = await (await redisNow()).pttl(IN_USE);
    expect(left).toBeGreaterThan(19 * 60_000);
    expect(left).toBeLessThanOrEqual(20 * 60_000);
  });
});
