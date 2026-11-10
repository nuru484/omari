// No I or O, no 0 or 1: a sale number is read aloud and typed.
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";

/** Every code a business's phones can have: a letter and a digit, like K7. */
export const DEVICE_CODES: readonly string[] = LETTERS.split("").flatMap(
  (letter) => DIGITS.split("").map((digit) => letter + digit),
);

/**
 * A code no phone of the business has yet, picked at random so codes say
 * nothing of the order phones were added. Null once all 192 are taken.
 */
export function freeDeviceCode(
  taken: ReadonlySet<string>,
  random: () => number = Math.random,
): null | string {
  const free = DEVICE_CODES.filter((code) => !taken.has(code));
  return free[Math.floor(random() * free.length)] ?? null;
}
