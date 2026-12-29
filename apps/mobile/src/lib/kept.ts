import type { Db } from "./db/db";

/*
 * What the server last answered, by the page that asked, so a page opened
 * again is drawn at once while it is read afresh behind. Kept in the
 * phone's own store as well, for when the app is next opened, and
 * forgotten when the person on the phone changes.
 */
const answers = new Map<string, unknown>();
/** More than anyone opens in a sitting; the oldest go first. */
const MOST = 100;
/** Longer than any page of a list: what is over is only held in memory. */
const LONGEST = 200_000;

let store: { db: Db; owner: string } | null = null;
/** Moves on as answers are forgotten, so a read begun before then adds none. */
let turn = 0;

/** Whether it comes back from JSON as it went in. */
const plain = (value: unknown): boolean => {
  if (value === null || value === undefined) return true;
  if (typeof value !== "object")
    return typeof value === "string" || typeof value === "boolean"
      ? true
      : Number.isFinite(value);
  if (Array.isArray(value)) return value.every(plain);
  const made: unknown = Object.getPrototypeOf(value);
  return (
    (made === Object.prototype || made === null) &&
    Object.values(value).every(plain)
  );
};

/**
 * Brings back what was kept for `owner`, and keeps what comes next. The
 * owner names the person and the version of the app: another's answers, or
 * ones an older version shaped, are deleted.
 */
export async function openAnswers(db: Db, owner: string): Promise<void> {
  const mine = turn;
  await db.run("DELETE FROM answers WHERE owner <> ?", [owner]);
  await db.run(
    "DELETE FROM answers WHERE key NOT IN (SELECT key FROM answers ORDER BY at DESC LIMIT ?)",
    [MOST],
  );
  const rows = await db.all<{ key: string; value: string }>(
    "SELECT key, value FROM answers ORDER BY at",
  );
  if (mine !== turn) return;
  for (const { key, value } of rows)
    if (!answers.has(key)) answers.set(key, JSON.parse(value));
  store = { db, owner };
}

export const lastAnswer = (key: string): unknown => answers.get(key);

export function keepAnswer(
  key: string,
  answer: unknown,
  now = Date.now(),
): void {
  answers.delete(key);
  answers.set(key, answer);
  const oldest = answers.keys().next();
  if (answers.size > MOST && !oldest.done) answers.delete(oldest.value);
  if (!store || answer === undefined || !plain(answer)) return;
  const value = JSON.stringify(answer);
  if (value.length > LONGEST) return;
  // Only a convenience: a page works the same when it could not be kept.
  void store.db
    .run(
      "INSERT INTO answers (key, owner, value, at) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET owner = excluded.owner, value = excluded.value, at = excluded.at",
      [key, store.owner, value, now],
    )
    .catch(() => undefined);
}

export const forgetAnswers = (): void => {
  turn += 1;
  answers.clear();
  void store?.db.run("DELETE FROM answers").catch(() => undefined);
  store = null;
};
