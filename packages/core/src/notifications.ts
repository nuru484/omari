import { z } from "zod";

import { zId } from "./schemas";

/** One thing a person should know, as every bell shows it. */
export interface NotificationView {
  body: string;
  createdAt: string;
  id: string;
  kind: string;
  /** Where it opens: under the business on its own side, an address in the console. */
  link: null | string;
  read: boolean;
  title: string;
}

export interface NotificationPage {
  next: null | string;
  notifications: NotificationView[];
  unread: number;
}

/** Marks the ones named as read, or all of them when none is. */
export const zNotificationsRead = z.strictObject({
  ids: z.array(zId).min(1).max(100).optional(),
});
