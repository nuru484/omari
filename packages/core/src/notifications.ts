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
  /**
   * What Omari announced and this person has not put away, newest first.
   * Absent from what an older phone kept.
   */
  announcements?: NotificationView[];
  next: null | string;
  notifications: NotificationView[];
  unread: number;
}

/** Marks the ones named as read, or all of them when none is. */
export const zNotificationsRead = z.strictObject({
  ids: z.array(zId).min(1).max(100).optional(),
});

export const ANNOUNCEMENT_KINDS = ["INFO", "MAINTENANCE", "INCIDENT"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

export const ANNOUNCEMENT_WORDS: Record<AnnouncementKind, string> = {
  INCIDENT: "Problem",
  INFO: "News",
  MAINTENANCE: "Planned work",
};

/** Whether a notification is Omari's own announcement, and of which kind. */
export const announcementKind = (kind: string): AnnouncementKind | null =>
  ANNOUNCEMENT_KINDS.find(
    (one) => kind === `announcement.${one.toLowerCase()}`,
  ) ?? null;

/** What Omari tells its businesses. It is out as soon as it is published. */
export const zAnnouncementInput = z.strictObject({
  body: z.string().trim().min(3).max(1000),
  /** The last day it shows. Null: until it is withdrawn, 90 days at most. */
  endsOn: z.iso.date().nullable(),
  id: zId,
  kind: z.enum(ANNOUNCEMENT_KINDS),
  /** Only businesses on this plan. Null: every business. */
  planId: zId.nullable(),
  title: z.string().trim().min(3).max(120),
});
export type AnnouncementInput = z.infer<typeof zAnnouncementInput>;

export interface AnnouncementRow {
  body: string;
  businesses: number;
  createdAt: string;
  createdBy: string;
  endsAt: null | string;
  id: string;
  kind: AnnouncementKind;
  /** The plan it went to; null for every business. */
  plan: null | string;
  /** People who opened it or put it away. */
  readers: number;
  title: string;
  withdrawnAt: null | string;
}
