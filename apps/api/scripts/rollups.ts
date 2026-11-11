import { markEveryDay, recomputeRollups } from "../src/modules/reports";
import { appDb, opsDb } from "../src/platform/db";

/*
 * Works every day's rollups out again from source (design 5.5):
 *
 *   npm run rollups -w @omari/api
 *
 * Reports read rollups, and a day gets its rollups when something marks
 * it. A database that had sales before it had rollups has days nothing
 * ever marked: this marks every day that has a sale, a return or an
 * expense, and works them out here, so the worker need not be running.
 * It is safe to run again: a day worked out twice is the same day.
 */
const say = (text: string) => process.stdout.write(`${text}\n`);

async function main(): Promise<void> {
  const marked = await markEveryDay();
  let done = 0;
  for (;;) {
    const { days } = await recomputeRollups(200);
    done += days;
    if (days === 0) break;
  }
  say(`Marked ${String(marked)} days and worked out ${String(done)}.`);
}

main()
  .catch((error: unknown) => {
    say(
      error instanceof Error ? (error.stack ?? error.message) : String(error),
    );
    process.exitCode = 1;
  })
  .finally(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));
