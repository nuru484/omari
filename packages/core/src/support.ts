import { z } from "zod";

import { zId } from "./schemas";

/*
 * Support: one place a business writes to Omari about anything, from the
 * phone or the web, and reads the answer.
 */

export const SUPPORT_TOPICS = ["PAYMENT", "SALES", "STOCK", "OTHER"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export const SUPPORT_TOPIC_WORDS: Record<SupportTopic, string> = {
  OTHER: "Something else",
  PAYMENT: "A payment",
  SALES: "Selling",
  STOCK: "Products and stock",
};

const zWords = z
  .string()
  .trim()
  .min(5, "Say a little more")
  .max(1000, "Keep it under 1,000 letters");

export const zSupportRequest = z.strictObject({
  /** Made by the sender, so sending twice asks once. */
  id: zId,
  message: zWords,
  topic: z.enum(SUPPORT_TOPICS),
});
export type SupportRequestInput = z.infer<typeof zSupportRequest>;

export const zSupportReply = z.strictObject({ reply: zWords });

export interface SupportRequestView {
  createdAt: string;
  id: string;
  message: string;
  repliedAt: null | string;
  reply: null | string;
  topic: SupportTopic;
}

/** The same as the console lists it: from whom, and how to call them. */
export interface SupportQueueRow extends SupportRequestView {
  businessId: string;
  businessName: string;
  from: string;
  phone: string;
}

/** What an owner decides the phone app shows their staff. */
export const zAppSettings = z.strictObject({ stockTools: z.boolean() });
export type AppSettings = z.infer<typeof zAppSettings>;
