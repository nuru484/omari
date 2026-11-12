/*
 * What a chart needs worked out before it is drawn: the columns a period
 * of days makes, the top of its axis, and how a figure moved. Days are
 * YYYY-MM-DD in Ghana, which keeps UTC.
 */

const DAY = 86_400_000;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "9 Nov" for "2026-11-09". */
const dayLabel = (day: string) =>
  `${String(Number(day.slice(8, 10)))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ""}`;

export interface Column {
  key: string;
  label: string;
  /** One figure for each series, in the order they were given. */
  values: number[];
}

/**
 * The columns of a chart over a period: one for each day up to a month,
 * each week (from its Monday) up to four months, and each month beyond
 * that, so there are never more than a screen holds. A day, week or month
 * with nothing in it keeps its place, empty.
 */
export function columns(
  rows: readonly { day: string; values: readonly number[] }[],
  from: string,
  to: string,
): Column[] {
  const [first, last] = [Date.parse(from), Date.parse(to)];
  const days = Math.round((last - first) / DAY) + 1;
  const keyOf = (at: number): [string, string] => {
    const day = new Date(at).toISOString().slice(0, 10);
    if (days <= 31) return [day, dayLabel(day)];
    if (days <= 123) {
      const monday = new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY)
        .toISOString()
        .slice(0, 10);
      return [monday, `Week of ${dayLabel(monday)}`];
    }
    const month = day.slice(0, 7);
    return [
      month,
      `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ""} ${month.slice(0, 4)}`,
    ];
  };
  const series = rows[0]?.values.length ?? 1;
  const made = new Map<string, Column>();
  for (let at = first; at <= last; at += DAY) {
    const [key, label] = keyOf(at);
    if (!made.has(key))
      made.set(key, {
        key,
        label,
        values: Array.from({ length: series }, () => 0),
      });
  }
  for (const row of rows) {
    const column = made.get(keyOf(Date.parse(row.day))[0]);
    if (!column) continue;
    column.values = column.values.map(
      (value, index) => value + (row.values[index] ?? 0),
    );
  }
  return [...made.values()];
}

/** The top of an axis that holds the figure: 1, 2 or 5 and its noughts. */
export function axisTop(max: number): number {
  if (max <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 5, 10]) if (step * unit >= max) return step * unit;
  return 10 * unit;
}

/** An amount of pesewas, short enough for an axis: "2.5K". */
export function compactCedis(pesewas: number): string {
  const cedis = pesewas / 100;
  const short = (value: number, unit: string) =>
    `${String(Math.round(value * 10) / 10)}${unit}`;
  if (cedis >= 1_000_000) return short(cedis / 1_000_000, "M");
  if (cedis >= 1_000) return short(cedis / 1_000, "K");
  return String(Math.round(cedis));
}

/** How a figure moved against the one before it; null when there is nothing to set it against. */
export function change(
  now: number,
  before: number,
): { direction: "down" | "same" | "up"; percent: number } | null {
  if (before <= 0) return null;
  const percent = Math.round(((now - before) / before) * 100);
  return {
    direction: percent > 0 ? "up" : percent < 0 ? "down" : "same",
    percent: Math.abs(percent),
  };
}
