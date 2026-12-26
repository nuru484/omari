import type { NotificationView } from "@omari/core";

/**
 * Where a notification opens in the app, from the page it names on the web;
 * null for what is only done there, such as paying for the plan.
 */
export function noticePath(link: null | string): null | string {
  if (!link) return null;
  const [page = "", next = "", last = ""] = link.split("/");
  switch (page) {
    case "help":
      return "/support";
    case "home":
      return "/";
    case "issues":
      return next ? `/manage/issue?id=${next}` : "/manage/issues";
    case "messages":
      return next ? `/manage/message?id=${next}` : "/manage/messages";
    case "payouts":
      return next ? `/manage/payout?id=${next}` : "/manage/payouts";
    case "sales":
      return next ? `/sale/${next}` : "/sales";
    case "staff":
      return "/manage/staff";
    case "stock":
      return next === "transfers" && last
        ? `/manage/stock-transfer?id=${last}`
        : "/manage/stock?low=1";
    case "texts":
      return "/manage/sms-credits";
    case "wallet":
      return "/manage/wallet";
    default:
      return null;
  }
}

/** "now", "12 min", "3 h", "2 days": how long ago, as short as it can be said. */
export function since(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${String(days)} days`;
}

/** The one to say out loud: the newest, unread, that was not there last time. */
export const freshNotice = (
  known: string | undefined,
  rows: readonly NotificationView[],
): NotificationView | null => {
  const [latest] = rows;
  // Ids are made in time order. The first look says nothing: it is not news.
  return known !== undefined && latest && latest.id > known && !latest.read
    ? latest
    : null;
};
