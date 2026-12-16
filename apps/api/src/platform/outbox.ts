import { newId } from "@omari/core";

import type { Prisma } from "../../generated/prisma/client";
import type { Db, Tx } from "./db";
import type { QueueName } from "./jobs";

import { alert, logger } from "./logging";

export interface DomainEvent {
  aggregateId: string;
  aggregateType: string;
  payload: Prisma.InputJsonObject;
  type: string;
  version?: number;
}

/**
 * Appends an event in the transaction of the change it describes, so a
 * committed change always has its event and a rolled back one never does.
 * The row takes the business the transaction serves.
 */
export async function appendEvent(
  tx: Tx,
  event: DomainEvent,
  occurredAt = new Date(),
): Promise<string> {
  const id = newId();
  await tx.outboxEvent.createMany({
    data: [
      {
        aggregateId: event.aggregateId,
        aggregateType: event.aggregateType,
        id,
        occurredAt,
        payload: event.payload,
        type: event.type,
        version: event.version ?? 1,
      },
    ],
  });
  return id;
}

interface Route {
  jobName: string;
  queue: QueueName;
}

const routes = new Map<string, Route[]>();

/** Sends events of a type to a queue. An event with no route is marked dispatched and kept as the record. */
export function routeEvent(
  type: string,
  queue: QueueName,
  jobName: string = type,
): void {
  const held = (routes.get(type) ?? []).filter(
    (route) => `${route.queue}/${route.jobName}` !== `${queue}/${jobName}`,
  );
  routes.set(type, [...held, { jobName, queue }]);
}

export type Publisher = (
  queue: QueueName,
  jobName: string,
  payload: unknown,
  jobId: string,
) => Promise<unknown>;

/** The tries after which a stuck event is reported. It is still tried after. */
export const OUTBOX_STALLED_AT = 10;

/** Doubling from 2 seconds to an hour, jittered over the upper half. */
export const retryDelayMs = (attempts: number): number => {
  const ceiling = Math.min(2_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);
  return Math.ceil(ceiling / 2 + Math.random() * (ceiling / 2));
};

interface PendingRow {
  aggregate_id: string;
  aggregate_type: string;
  attempts: number;
  business_id: null | string;
  id: string;
  occurred_at: Date;
  payload: unknown;
  type: string;
  version: number;
}

/**
 * Publishes pending events oldest first, each claimed, published and marked
 * in a transaction of its own with SKIP LOCKED, so two relays never publish
 * one event and a slow queue never holds a batch open. Delivery is at least
 * once: consumers are idempotent on the event id. Runs as omari_ops.
 */
export async function relayOutbox(
  db: Db,
  publish: Publisher,
  options: { batchSize?: number; now?: Date } = {},
): Promise<{
  failed: number;
  published: number;
  skipped: number;
  stalled: number;
}> {
  const now = options.now ?? new Date();
  const result = { failed: 0, published: 0, skipped: 0, stalled: 0 };
  const tried: string[] = [];
  for (let taken = 0; taken < (options.batchSize ?? 100); taken++) {
    const handled = await db.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<PendingRow[]>`
          SELECT id, business_id, type, version, aggregate_type, aggregate_id, payload, occurred_at, attempts
          FROM outbox_event
          WHERE dispatched_at IS NULL
            AND (next_attempt_at IS NULL OR next_attempt_at <= ${now})
            AND NOT (id = ANY(${tried}::uuid[]))
          ORDER BY occurred_at, id
          LIMIT 1
          FOR UPDATE SKIP LOCKED`;
        if (!row) return false;
        tried.push(row.id);
        const targets = routes.get(row.type) ?? [];
        try {
          for (const target of targets)
            await publish(
              target.queue,
              target.jobName,
              {
                aggregateId: row.aggregate_id,
                aggregateType: row.aggregate_type,
                businessId: row.business_id,
                eventId: row.id,
                occurredAt: row.occurred_at.toISOString(),
                payload: row.payload,
                type: row.type,
                version: row.version,
              },
              // One job id per event and route: a re-add after a partial failure is ignored by the queue, which refuses an id with a colon.
              `${row.id}-${target.jobName}`,
            );
          await tx.outboxEvent.update({
            data: {
              attempts: { increment: 1 },
              dispatchedAt: new Date(),
              lastError: null,
            },
            where: { id: row.id },
          });
          if (targets.length === 0) result.skipped++;
          else result.published++;
        } catch (error) {
          const attempts = row.attempts + 1;
          await tx.outboxEvent.update({
            data: {
              attempts,
              lastError: (error instanceof Error
                ? error.message
                : String(error)
              ).slice(0, 1000),
              nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)),
            },
            where: { id: row.id },
          });
          logger.warn(
            { attempts, err: error, eventId: row.id, type: row.type },
            "outbox publish failed",
          );
          result.failed++;
          if (attempts === OUTBOX_STALLED_AT) result.stalled++;
        }
        return true;
      },
      { timeout: 15_000 },
    );
    if (!handled) break;
  }
  if (result.stalled > 0)
    alert("outbox events stalled", { stalled: result.stalled });
  return result;
}

/** Alerts when the oldest undispatched event is older than five minutes (design 13.2). */
export async function checkOutboxLag(
  db: Db,
  now = new Date(),
): Promise<number> {
  const oldest = await db.outboxEvent.findFirst({
    orderBy: { occurredAt: "asc" },
    select: { occurredAt: true },
    where: { dispatchedAt: null },
  });
  // An event written a moment after `now` was read is not behind at all.
  const lagMs = oldest
    ? Math.max(0, now.getTime() - oldest.occurredAt.getTime())
    : 0;
  if (lagMs > 5 * 60_000) alert("outbox lagging", { lagMs });
  return lagMs;
}
