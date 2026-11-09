import { QueueEvents } from "bullmq";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { closeQueues, queue, startWorker, writeSchedules } from "./jobs";
import { reportError } from "./logging";

vi.mock("./logging", async (original) => ({
  ...(await original<typeof import("./logging")>()),
  reportError: vi.fn(),
}));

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
});
