const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (n: number) => String(n).padStart(2, "0");

/** "14:05", in the phone's own time. */
export const formatTime = (at: Date): string =>
  `${two(at.getHours())}:${two(at.getMinutes())}`;

/** "9 Nov 2026". */
export const formatDate = (at: Date): string =>
  `${String(at.getDate())} ${MONTHS[at.getMonth()] ?? ""} ${String(at.getFullYear())}`;
