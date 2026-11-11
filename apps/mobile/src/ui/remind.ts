import { manage } from "../lib/runtime";
import { confirm } from "./confirm";

const credits = (n: number | string) =>
  `${String(n)} ${Number(n) === 1 ? "credit" : "credits"}`;
const goes = (sendsAt: string) =>
  new Date(sendsAt) > new Date() ? "at 8 in the morning" : "now";

/**
 * UI-SPEC 4.7 item 194: shows a reminder as it will read, with what it
 * uses, and sends it if told to. Resolves to what to say, or null when the
 * person changed their mind; rejects when it could not be done.
 */
export async function remindOne(
  businessId: string,
  customerId: string,
): Promise<null | string> {
  const view = await manage.reminderPreview(businessId, customerId);
  if (view.remindedAt)
    return "They were reminded in the last day. You can remind them again tomorrow.";
  if (BigInt(view.available) < BigInt(view.credits))
    return "You have no SMS credit for a reminder.";
  const sure = await confirm({
    title: "Send this reminder?",
    body: `${view.text}\n\nUses ${credits(view.credits)}. You have ${credits(view.available)}. It goes ${goes(view.sendsAt)}.`,
    confirm: "Send the reminder",
    cancel: "Not now",
  });
  if (!sure) return null;
  await manage.sendReminder(businessId, customerId);
  return "Reminder sent.";
}

/** UI-SPEC 4.7 item 197: the same for everyone who owes, with what it comes to first. */
export async function remindAll(businessId: string): Promise<null | string> {
  const view = await manage.remindersPreview(businessId);
  const left =
    view.reminded > 0
      ? ` ${String(view.reminded)} reminded in the last day ${view.reminded === 1 ? "is" : "are"} left out.`
      : "";
  if (view.customers === 0) return `There is nobody to remind now.${left}`;
  if (view.short !== "0")
    return `You are ${credits(view.short)} short, so no reminder was sent.`;
  const sure = await confirm({
    title: "Remind everyone who owes?",
    body: `${String(view.customers)} ${view.customers === 1 ? "customer gets" : "customers get"} a text message with what they owe, ${goes(view.sendsAt)}.${left} It uses ${credits(view.credits)}; you have ${credits(view.available)}.`,
    confirm: "Send the reminders",
    cancel: "Not now",
  });
  if (!sure) return null;
  const done = await manage.sendReminders(businessId);
  return `${String(done.sent)} ${done.sent === 1 ? "customer was" : "customers were"} reminded.`;
}
