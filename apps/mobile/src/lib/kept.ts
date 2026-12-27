/*
 * What the server last answered, by the page that asked, so a page opened
 * again is drawn at once while it is read afresh behind. In memory only,
 * and forgotten when the person on the phone changes.
 */
const answers = new Map<string, unknown>();
/** More than anyone opens in a sitting; the oldest go first. */
const MOST = 100;

export const lastAnswer = (key: string): unknown => answers.get(key);

export function keepAnswer(key: string, answer: unknown): void {
  answers.delete(key);
  answers.set(key, answer);
  const oldest = answers.keys().next();
  if (answers.size > MOST && !oldest.done) answers.delete(oldest.value);
}

export const forgetAnswers = (): void => {
  answers.clear();
};
