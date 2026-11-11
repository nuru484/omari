import {
  AppError,
  newId,
  SMS_MAX_SEGMENTS,
  smsStats,
  tidySms,
} from "@omari/core";

import type { SmsKind } from "../../../generated/prisma/client";

import { env } from "../../platform/config";
import { opsDb, type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";
import { deliverSms } from "../../platform/sms";
import { approvedSender } from "./sender-id.usecase";
import {
  arkeselDeliveryOutcome,
  frogDeliveryOutcome,
  GatewayError,
  type SmsDeliveryOutcome,
} from "../../platform/sms-gateway";

/*
 * A business's text messages (design 7.20). A message is written in the
 * transaction of whatever caused it, and sent afterwards by the worker:
 * nothing waits on a provider inside a transaction, and a message is sent
 * at most once. Its delivery report, when the provider gives one, is
 * recorded against it.
 */

/** How long a taken message may go unanswered before its send is given up as unknown. */
const STALE_MS = 10 * 60_000;

/**
 * Writes a message to be sent, in the caller's transaction. The text is
 * made plain and counted here: what is stored is what is sent and charged.
 */
export async function queueSms(
  tx: Tx,
  message: {
    businessId: string;
    customerId?: null | string;
    kind: SmsKind;
    /** Left out, the business's own approved sender name is used where it has one. */
    senderId?: null | string;
    text: string;
    to: string;
  },
): Promise<{ id: string; segments: number }> {
  const body = tidySms(message.text);
  const { segments } = smsStats(body);
  if (segments === 0)
    throw new AppError("VALIDATION_FAILED", "the message is empty");
  if (segments > SMS_MAX_SEGMENTS)
    throw new AppError(
      "VALIDATION_FAILED",
      `the message is longer than ${String(SMS_MAX_SEGMENTS)} texts`,
    );
  const id = newId();
  await tx.smsMessage.create({
    data: {
      body,
      businessId: message.businessId,
      customerId: message.customerId ?? null,
      id,
      kind: message.kind,
      segments,
      senderId:
        message.senderId === undefined
          ? await approvedSender(tx, message.businessId)
          : message.senderId,
      to: message.to,
    },
  });
  return { id, segments };
}

/** Where a provider reports a message's delivery, where it takes one a message. */
const callbackUrl = (): string | undefined =>
  env.PUBLIC_API_URL && env.SMS_WEBHOOK_SECRET
    ? `${env.PUBLIC_API_URL.replace(/\/+$/, "")}/v1/webhooks/sms/arkesel/${env.SMS_WEBHOOK_SECRET}`
    : undefined;

/**
 * Sends what is waiting, oldest first. Each message is taken under a lock
 * that skips what another worker holds, so it is sent by one worker, once.
 * A provider's refusal fails it with the reason. A message taken long ago
 * and never answered is failed as unknown and never tried again: a
 * customer is not texted twice to be sure.
 */
export async function sendQueuedSms(
  limit = 50,
  now: Date = new Date(),
): Promise<{ failed: number; sent: number }> {
  const stale = await opsDb.smsMessage.updateMany({
    data: {
      error: "The send was interrupted, and whether it went is not known",
      status: "FAILED",
    },
    where: {
      claimedAt: { lt: new Date(now.getTime() - STALE_MS) },
      status: "SENDING",
    },
  });
  if (stale.count > 0)
    alert("sms sends were interrupted", { messages: stale.count });

  const taken = await opsDb.$queryRaw<
    {
      body: string;
      business_id: string;
      id: string;
      sender_id: null | string;
      to: string;
    }[]
  >`
    UPDATE sms_message SET status = 'SENDING', claimed_at = ${now}
    WHERE (business_id, id) IN (
      SELECT business_id, id FROM sms_message
      WHERE status = 'QUEUED'
      ORDER BY created_at, id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING business_id, id, body, sender_id, "to"`;

  let sent = 0;
  let failed = stale.count;
  for (const message of taken) {
    const where = {
      businessId_id: { businessId: message.business_id, id: message.id },
    };
    try {
      const reportTo = callbackUrl();
      const result = await deliverSms({
        ...(reportTo ? { callbackUrl: reportTo } : {}),
        ...(message.sender_id ? { senderId: message.sender_id } : {}),
        text: message.body,
        to: message.to,
      });
      await opsDb.smsMessage.update({
        data: {
          provider: result.provider,
          providerMessageId: result.providerMessageId,
          sentAt: new Date(),
          status: "SENT",
        },
        where,
      });
      sent++;
    } catch (error) {
      failed++;
      await opsDb.smsMessage.update({
        data: {
          error: (error instanceof GatewayError
            ? error.message
            : "The message could not be sent"
          ).slice(0, 300),
          status: "FAILED",
        },
        where,
      });
      if (!(error instanceof GatewayError))
        alert("sms send failed unexpectedly", { messageId: message.id });
    }
  }
  return { failed, sent };
}

/**
 * Records what a provider says became of a message it took. A report for
 * an id nobody sent is acknowledged and ignored, a report that says only
 * "pending" changes nothing, and a repeat leaves a settled message as it is.
 */
export async function recordDeliveryReport(report: {
  messageId: string;
  outcome: SmsDeliveryOutcome;
  provider: "arkesel" | "frog";
  reason: string;
}): Promise<number> {
  if (report.outcome === "pending" || report.messageId === "") return 0;
  const updated = await opsDb.smsMessage.updateMany({
    data:
      report.outcome === "delivered"
        ? { deliveredAt: new Date(), status: "DELIVERED" }
        : { error: report.reason.slice(0, 300), status: "FAILED" },
    where: {
      provider: report.provider,
      providerMessageId: report.messageId,
      status: "SENT",
    },
  });
  return updated.count;
}

/** A provider's delivery report as it posts it, read into one shape. */
export function readDeliveryReport(
  provider: "arkesel" | "frog",
  body: unknown,
): Parameters<typeof recordDeliveryReport>[0] {
  const text = (key: string) => {
    const value = (body as null | Record<string, unknown>)?.[key];
    return typeof value === "string" || typeof value === "number"
      ? String(value)
      : "";
  };
  const status = text("status");
  return provider === "frog"
    ? {
        messageId: text("msgid"),
        outcome: frogDeliveryOutcome(status),
        provider,
        reason: `${status} ${text("reason")}`.trim(),
      }
    : {
        messageId: text("id") || text("sms_id"),
        outcome: arkeselDeliveryOutcome(status),
        provider,
        reason: status,
      };
}
