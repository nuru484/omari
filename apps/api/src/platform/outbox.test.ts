import { newId } from "@omari/core";
import { Queue } from "bullmq";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appDb, opsDb, withTenant } from "./db";
import {
  appendEvent,
  checkOutboxLag,
  type Publisher,
  relayOutbox,
  routeEvent,
} from "./outbox";

const a = newId();
const event = (type: string) => ({
  aggregateId: newId(),
  aggregateType: "test",
  payload: { amount: "100" },
  type,
});

// Only this file writes events; anything left pending by an earlier run is set aside.
beforeEach(async () => {
  await opsDb.$executeRaw`UPDATE outbox_event SET dispatched_at = now() WHERE dispatched_at IS NULL`;
});

describe("appendEvent", () => {
  it("stores the event with the business the transaction serves", async () => {
    const id = await withTenant(a, (tx) =>
      appendEvent(tx, event("test.stored")),
    );
    expect(await opsDb.outboxEvent.findUnique({ where: { id } })).toMatchObject(
      {
        businessId: a,
        dispatchedAt: null,
        payload: { amount: "100" },
      },
    );
  });

  it("cannot be read back by omari_app", async () => {
    await expect(withTenant(a, (tx) => tx.outboxEvent.count())).rejects.toThrow(
      /permission denied/,
    );
    await expect(appDb.outboxEvent.count()).rejects.toThrow(
      /permission denied/,
    );
  });

  it("rolls back with the change it describes", async () => {
    const type = `test.${newId()}`;
    await expect(
      withTenant(a, async (tx) => {
        await appendEvent(tx, event(type));
        throw new Error("use case failed");
      }),
    ).rejects.toThrow("use case failed");
    expect(await opsDb.outboxEvent.count({ where: { type } })).toBe(0);
  });
});

describe("relayOutbox", () => {
  it("publishes a routed event once, with its business, and marks it", async () => {
    const type = `test.${newId()}`;
    routeEvent(type, "maintenance");
    const id = await withTenant(a, (tx) => appendEvent(tx, event(type)));
    const publish = vi.fn<Publisher>(async () => undefined);

    expect(await relayOutbox(opsDb, publish)).toMatchObject({ published: 1 });
    expect(publish).toHaveBeenCalledWith(
      "maintenance",
      type,
      expect.objectContaining({ businessId: a, eventId: id, type }),
      `${id}-${type}`,
    );
    expect(await relayOutbox(opsDb, publish)).toMatchObject({ published: 0 });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("gives each event an id the real queue takes, once", async () => {
    const type = `test.${newId()}`;
    routeEvent(type, "maintenance");
    const id = await withTenant(a, (tx) => appendEvent(tx, event(type)));
    // A queue of its own, so no other file's worker takes the job.
    const real = new Queue(`outbox-test-${newId()}`, {
      connection: { url: process.env.REDIS_URL ?? "" },
    });
    const publish: Publisher = (_q, name, payload, jobId) =>
      real.add(name, payload, { jobId });
    try {
      expect(await relayOutbox(opsDb, publish)).toMatchObject({
        failed: 0,
        published: 1,
      });
      await publish("maintenance", type, {}, `${id}-${type}`);
      expect(await real.getJobCountByTypes("waiting")).toBe(1);
    } finally {
      await real.obliterate({ force: true });
      await real.close();
    }
  });

  it("marks an event nobody consumes without publishing it", async () => {
    const id = await withTenant(a, (tx) =>
      appendEvent(tx, event(`test.${newId()}`)),
    );
    const publish = vi.fn<Publisher>(async () => undefined);
    // Other test files append events of their own while this runs, and
    // nothing routes theirs here either: at least this one is passed over.
    const relayed = await relayOutbox(opsDb, publish);
    expect(relayed.published).toBe(0);
    expect(relayed.skipped).toBeGreaterThanOrEqual(1);
    expect(publish).not.toHaveBeenCalled();
    expect(
      (await opsDb.outboxEvent.findUnique({ where: { id } }))?.dispatchedAt,
    ).not.toBeNull();
  });

  it("keeps a failed event and tries it again only when its time comes", async () => {
    const type = `test.${newId()}`;
    routeEvent(type, "maintenance");
    const id = await withTenant(a, (tx) => appendEvent(tx, event(type)));
    const now = new Date();

    expect(
      await relayOutbox(opsDb, () => Promise.reject(new Error("redis down")), {
        now,
      }),
    ).toMatchObject({
      failed: 1,
    });
    const failed = await opsDb.outboxEvent.findUniqueOrThrow({ where: { id } });
    expect(failed).toMatchObject({
      attempts: 1,
      dispatchedAt: null,
      lastError: "redis down",
    });
    expect(failed.nextAttemptAt!.getTime()).toBeGreaterThan(now.getTime());

    const publish = vi.fn<Publisher>(async () => undefined);
    expect(await relayOutbox(opsDb, publish, { now })).toMatchObject({
      published: 0,
    });
    expect(
      await relayOutbox(opsDb, publish, { now: failed.nextAttemptAt! }),
    ).toMatchObject({ published: 1 });
  });

  it("publishes each event once when relays run side by side", async () => {
    const type = `test.${newId()}`;
    routeEvent(type, "maintenance");
    await withTenant(a, async (tx) => {
      for (let i = 0; i < 20; i++) await appendEvent(tx, event(type));
    });
    const seen: string[] = [];
    const publish: Publisher = async (_q, _j, _p, jobId) => {
      seen.push(jobId);
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
    await Promise.all([
      relayOutbox(opsDb, publish),
      relayOutbox(opsDb, publish),
      relayOutbox(opsDb, publish),
    ]);
    expect(seen).toHaveLength(20);
    expect(new Set(seen).size).toBe(20);
  });
});

describe("checkOutboxLag", () => {
  it("measures the oldest event still waiting", async () => {
    // Other test files append events while this runs, so "nothing is
    // waiting" cannot be asked of a shared database: only this event can.
    const occurredAt = new Date(Date.now() - 6 * 60_000);
    await withTenant(a, (tx) =>
      appendEvent(tx, event(`test.${newId()}`), occurredAt),
    );
    expect(await checkOutboxLag(opsDb)).toBeGreaterThan(5 * 60_000);
  });
});
