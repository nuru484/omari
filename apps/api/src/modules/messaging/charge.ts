import { AppError, newId, newToken, type OpenCharge } from "@omari/core";
import { randomInt } from "node:crypto";

import type { Tx } from "../../platform/db";

/*
 * What a business pays Omari, once, for its texts to be its own: a sender
 * name, or sending through its own account at a provider. The money and
 * its page are the payments module's; this makes something to pay.
 */

type Kind = "OWN_SMS" | "SENDER_NAME";

const OPEN_FOR_MS = 24 * 3_600_000;

const waiting = (businessId: string, kind: Kind) => ({
  businessId,
  expiresAt: { gt: new Date() },
  kind,
  status: "OPEN" as const,
});

/** The one waiting to be paid, if there is one. */
export async function openCharge(
  tx: Tx,
  businessId: string,
  kind: Kind,
): Promise<null | ({ name: string } & OpenCharge)> {
  const charge = await tx.platformCharge.findFirst({
    orderBy: { createdAt: "desc" },
    where: waiting(businessId, kind),
  });
  return (
    charge && {
      amount: charge.amount.toString(),
      name: charge.senderName ?? "",
      payPath: `/pay/${charge.payToken}`,
    }
  );
}

/**
 * Ends what was waiting to be paid, so one price stands at a time. Refused
 * while the customer is paying it: that money must have something to land on.
 */
export async function dropOpenCharges(
  tx: Tx,
  businessId: string,
  kind: Kind,
): Promise<void> {
  // One at a time a business: two presses at once make one thing to pay.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`charge:${kind}:${businessId}`}, 0))`;
  const where = { businessId, kind, status: "OPEN" as const };
  const paying = await tx.platformCharge.count({
    where: {
      ...where,
      attempts: { some: { status: { in: ["CREATED", "PENDING", "UNKNOWN"] } } },
    },
  });
  if (paying > 0) throw new AppError("ATTEMPT_IN_PROGRESS");
  await tx.platformCharge.updateMany({ data: { status: "CANCELLED" }, where });
}

export async function raiseCharge(
  tx: Tx,
  charge: {
    amount: bigint;
    businessId: string;
    createdBy: string;
    kind: Kind;
    senderName?: string;
  },
): Promise<string> {
  await dropOpenCharges(tx, charge.businessId, charge.kind);
  const { id } = await tx.platformCharge.create({
    data: {
      ...charge,
      expiresAt: new Date(Date.now() + OPEN_FOR_MS),
      id: newId(),
      number: `P-${String(randomInt(1_000_000)).padStart(6, "0")}`,
      payToken: newToken(),
    },
  });
  return id;
}
