import type { ConsoleWaiting, OperatorPermission } from "@omari/core";

import { opsDb } from "../../platform/db";
import { type OperatorContext } from "./operator";

/**
 * How much waits on Omari in each queue the operator may open: the counts
 * beside the menu. Each asks for the same rows its own queue lists.
 */
export async function waitingCounts(
  operator: OperatorContext,
): Promise<ConsoleWaiting> {
  const queues: [
    keyof ConsoleWaiting,
    OperatorPermission,
    () => Promise<number>,
  ][] = [
    [
      "verification",
      "verification.review",
      () =>
        opsDb.verificationCase.count({
          where: {
            business: { status: { in: ["SUBMITTED", "IN_REVIEW"] } },
            submittedAt: { not: null },
          },
        }),
    ],
    [
      "wallets",
      "wallet.review",
      () =>
        opsDb.settlementAccount.count({
          where: { codeConfirmedAt: { not: null }, status: "PENDING_REVIEW" },
        }),
    ],
    [
      "support",
      "merchant.read",
      () => opsDb.supportRequest.count({ where: { repliedAt: null } }),
    ],
    [
      "exceptions",
      "payment.resolve",
      () => opsDb.paymentException.count({ where: { status: "OPEN" } }),
    ],
    [
      "sender-ids",
      "sender.review",
      () => opsDb.senderId.count({ where: { status: "REQUESTED" } }),
    ],
  ];
  return Object.fromEntries(
    await Promise.all(
      queues
        .filter(([, permission]) => operator.permissions.has(permission))
        .map(async ([queue, , count]) => [queue, await count()] as const),
    ),
  );
}
