import { PrismaPg } from "@prisma/adapter-pg";

import { type Prisma, PrismaClient } from "../../generated/prisma/client";
import { env } from "./config";

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

const connect = (connectionString: string): Db =>
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      // Waiting longer than this for a free connection is an answer in itself:
      // a request that queues for ever only makes the next one queue behind it.
      connectionTimeoutMillis: 10_000,
      max: env.DB_POOL_MAX,
    }),
    // A burst waits its turn for a connection; two seconds, the default,
    // turned the back of a busy queue into errors.
    transactionOptions: { maxWait: 8_000 },
  });

/** omari_app: row-level security always applies. Tenant work goes through withTenant. */
export const appDb = connect(env.DATABASE_URL);
/** omari_ops: bypasses row-level security. Operator paths and the outbox relay only. */
export const opsDb = connect(env.OPS_DATABASE_URL);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs a use case in one transaction scoped to a business: row-level security
 * shows and accepts only that business's rows. The setting is local to the
 * transaction, so it is safe through a transaction-mode pooler.
 */
export function withTenant<T>(
  businessId: string,
  work: (tx: Tx) => Promise<T>,
  db: Db = appDb,
  /** For the rare use case that writes thousands of rows at once. */
  timeoutMs?: number,
): Promise<T> {
  if (!UUID.test(businessId))
    throw new Error(`Not a business id: ${businessId}`);
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
      // The role's own limit of 30 seconds would end it first. Its clock is
      // already running, and only a limit cleared and set again restarts it.
      if (timeoutMs !== undefined) {
        await tx.$executeRaw`SELECT set_config('transaction_timeout', '0', true)`;
        await tx.$executeRaw`SELECT set_config('transaction_timeout', ${String(timeoutMs)}, true)`;
      }
      return work(tx);
    },
    timeoutMs === undefined ? {} : { timeout: timeoutMs },
  );
}

/**
 * Runs a read as a person who has not chosen a business: row-level security
 * shows only their own memberships and the businesses those name (design 3.6).
 */
export function withPerson<T>(
  personId: string,
  work: (tx: Tx) => Promise<T>,
  db: Db = appDb,
): Promise<T> {
  if (!UUID.test(personId)) throw new Error(`Not a person id: ${personId}`);
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
    return work(tx);
  });
}

/** Whether a write failed on a unique key: the row another writer got in first. */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";
