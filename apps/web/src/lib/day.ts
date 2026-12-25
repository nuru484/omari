/** A day as the API writes it (2026-12-25), and as a calendar holds it. */
export const toDate = (day: string): Date | undefined => {
  const [year, month, date] = day.split("-").map(Number);
  return year && month && date ? new Date(year, month - 1, date) : undefined;
};

export const toDay = (date: Date): string =>
  [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "25 Dec 2026", the same on the server and in every browser. */
export const dayWord = (day: string): string => {
  const [year = "", month, date] = day.split("-");
  return `${String(Number(date))} ${MONTHS[Number(month) - 1] ?? ""} ${year}`;
};

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/**
 * The same number of days, next to the ones given: before them (-1) or
 * after (1). Never past `max`: a period that would run over it is cut there.
 */
export function shiftPeriod(
  { from, to }: { from: string; to: string },
  way: -1 | 1,
  max: string,
): { from: string; to: string } {
  const by = way * (at(to) - at(from) + DAY);
  const cap = (time: number) => iso(Math.min(time, at(max)));
  return { from: cap(at(from) + by), to: cap(at(to) + by) };
}
