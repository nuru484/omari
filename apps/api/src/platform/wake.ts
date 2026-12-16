import { logger } from "./logging";
import { redisNow } from "./rate-limit";

/*
 * When the worker's frequent jobs run. The database is billed for the time
 * it is awake and sleeps after five minutes with no queries, so a job that
 * asks it something every few seconds must not run all night for nobody.
 * Nearly everything those jobs look for starts with a request, so while
 * Omari is in use each keeps its own pace, and otherwise the first firing
 * of each hour catches what was left. Both answers come from Redis alone.
 */

const HOUR_MS = 3_600_000;
/** How long after the last request Omari still counts as in use. */
const IN_USE_MS = 20 * 60_000;
export const IN_USE = "wake:in-use";

/** Notes that Omari is in use now. Never fails its caller. */
export async function markInUse(): Promise<void> {
  try {
    await (await redisNow()).set(IN_USE, "1", "PX", IN_USE_MS);
  } catch (error) {
    logger.warn({ err: error }, "use not noted: redis is away");
  }
}

/**
 * Whether this firing of a frequent job runs. Where Redis cannot answer it
 * does: work is never skipped for want of the answer.
 */
export async function mayRun(job: string, now = Date.now()): Promise<boolean> {
  try {
    const redis = await redisNow();
    if ((await redis.exists(IN_USE)) === 1) return true;
    const turn = `wake:idle:${job}:${String(Math.floor(now / HOUR_MS))}`;
    return (await redis.set(turn, "1", "PX", HOUR_MS, "NX")) === "OK";
  } catch (error) {
    logger.warn({ err: error, job }, "use not read: redis is away");
    return true;
  }
}
