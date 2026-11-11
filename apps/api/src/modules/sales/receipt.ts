import {
  AppError,
  Money,
  newToken,
  type ReceiptSettings,
  type ReceiptSmsState,
  receiptSmsText,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import { type Tx } from "../../platform/db";
import { queueSms } from "../messaging";

/*
 * A sale's receipt (design 7.19): the page a customer opens by a random
 * token, and the text that carries its link when the business has
 * receipts on and the sale has a number to send it to.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/**
 * Texts the receipt's link where a text is due: receipts are on and the
 * sale's customer has a number. It uses a credit; with none left nothing
 * is sent, the sale stands, and the receipt says so.
 */
async function textReceipt(
  tx: Tx,
  sale: { businessId: string; saleId: string; token: string },
): Promise<null | ReceiptSmsState> {
  const settings = await tx.businessSettings.findUnique({
    select: { receiptSms: true },
    where: { businessId: sale.businessId },
  });
  if (!settings?.receiptSms) return null;
  const row = await tx.sale.findFirstOrThrow({
    select: {
      customer: { select: { anonymisedAt: true, id: true, phone: true } },
      number: true,
      total: true,
    },
    where: { id: sale.saleId },
  });
  // A customer who asked to be forgotten has no number any more.
  if (!row.customer || row.customer.anonymisedAt) return null;
  const business = await tx.business.findFirstOrThrow({
    select: { name: true },
    where: { id: sale.businessId },
  });
  try {
    await queueSms(tx, {
      businessId: sale.businessId,
      customerId: row.customer.id,
      kind: "RECEIPT",
      text: receiptSmsText({
        business: business.name,
        number: row.number,
        total: Money.format(Money.of(row.total)),
        url: `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/r/${sale.token}`,
      }),
      to: row.customer.phone,
    });
    return "QUEUED";
  } catch (error) {
    if (error instanceof AppError && error.code === "INSUFFICIENT_SMS_CREDITS")
      return "NO_CREDITS";
    throw error;
  }
}

/**
 * Gives a completed sale its receipt, once, and texts it where a text is
 * due. A sale that has one already is left as it is, so completing it
 * again texts nobody twice. `token` is one the phone made, so the cashier
 * could share the link with no network; one that is already someone's is
 * a unique violation and the sale is refused: it is 128 random bits.
 */
export async function issueReceipt(
  tx: Tx,
  sale: { businessId: string; saleId: string; token?: string | undefined },
): Promise<void> {
  const { businessId, saleId } = sale;
  if ((await tx.receipt.count({ where: { businessId, saleId } })) > 0) return;
  const token = sale.token ?? newToken();
  await tx.receipt.create({
    data: {
      businessId,
      saleId,
      sms: await textReceipt(tx, { businessId, saleId, token }),
      token,
    },
  });
}

const read = async (tx: Tx, businessId: string): Promise<ReceiptSettings> => {
  const settings = await tx.businessSettings.findUnique({
    select: { receiptFooter: true, receiptSms: true },
    where: { businessId },
  });
  return {
    footer: settings?.receiptFooter ?? null,
    sms: settings?.receiptSms ?? false,
  };
};

/** Whether the business texts receipts, and the line at the foot of each. */
export const receiptSettings = (
  session: Session,
  businessId: string,
): Promise<ReceiptSettings> =>
  withActor(session, businessId, "settings.business", (tx) =>
    read(tx, businessId),
  );

/** Turns texted receipts on or off and sets the foot line. Sales already made keep what they did. */
export const saveReceiptSettings = (
  session: Session,
  businessId: string,
  input: ReceiptSettings,
): Promise<ReceiptSettings> =>
  withActor(session, businessId, "settings.business", async (tx, actor) => {
    requireApproved(actor);
    const before = await read(tx, businessId);
    const data = {
      receiptFooter: input.footer,
      receiptSms: input.sms,
      updatedAt: new Date(),
    };
    await tx.businessSettings.upsert({
      create: { ...data, businessId },
      update: data,
      where: { businessId },
    });
    await writeAudit(tx, {
      action: "receipt_settings.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: input,
      before,
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
    return input;
  });
