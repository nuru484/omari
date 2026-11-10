const ACCRA = new Intl.DateTimeFormat("en-CA", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "Africa/Accra",
  year: "numeric",
});

/** The calendar day in Ghana an instant belongs to, as a date at midnight UTC (design 6.7). */
export const businessDate = (at: Date): Date =>
  new Date(`${ACCRA.format(at)}T00:00:00.000Z`);
