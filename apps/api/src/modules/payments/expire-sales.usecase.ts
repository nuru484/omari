import { Prisma } from "../../../generated/prisma/client";
import { opsDb, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { endUnpaidSale } from "../sales";
import { applySignal } from "./apply-signal.usecase";
import { providerOf } from "./infra/providers";

/**
 * Ends the sales whose time to be paid has run out (design 7.9): stock
 * held for them is free again and what the cashier was handed goes back.
 *
 * A sale with a payment still in progress has waited to its hard cap.
 * Before it is ended, the provider is asked one last time: if the customer
 * did pay, the sale is completed as paid in time, since the money moved
 * while the sale was waiting and only the news was late. Otherwise the
 * attempt is failed with the sale, and money that still arrives afterwards
 * is kept for a person (S5, INV-13). No charge is ever sent from here.
 */
export async function expireSales(
  now: Date = new Date(),
  only?: { businessId: string },
): Promise<{ completed: number; expired: number }> {
  // The status written out, so the index of waiting sales is used (sweep).
  const waiting = await opsDb.$queryRaw<{ businessId: string; id: string }[]>`
    SELECT business_id AS "businessId", id FROM sale
    WHERE status = 'AWAITING_PAYMENT' AND expires_at <= ${now}
      ${only ? Prisma.sql`AND business_id = ${only.businessId}::uuid` : Prisma.empty}
    ORDER BY expires_at LIMIT 200`;
  if (waiting.length === 0) return { completed: 0, expired: 0 };
  const due = await opsDb.sale.findMany({
    orderBy: { expiresAt: "asc" },
    select: {
      businessId: true,
      expiresAt: true,
      id: true,
      tenders: {
        select: {
          attempts: {
            select: {
              id: true,
              ownAccount: true,
              provider: true,
              requestReference: true,
            },
            where: { status: { in: ["CREATED", "PENDING", "UNKNOWN"] } },
          },
        },
      },
    },
    where: {
      businessId: { in: waiting.map((sale) => sale.businessId) },
      id: { in: waiting.map((sale) => sale.id) },
    },
  });
  let completed = 0;
  let expired = 0;
  for (const sale of due) {
    const { businessId, id } = sale;
    try {
      for (const attempt of sale.tenders.flatMap((tender) => tender.attempts)) {
        // Outside any transaction, like every call to a provider.
        const said = await (
          await providerOf({ ...attempt, businessId })
        )
          ?.fetchStatus(attempt.requestReference)
          .catch((error: unknown) => {
            reportError(error, { attemptId: attempt.id }, "last status query");
            return undefined;
          });
        await withTenant(businessId, (tx) =>
          said?.status === "succeeded"
            ? applySignal(
                tx,
                attempt.id,
                {
                  amountMinor: said.amountMinor,
                  currency: "GHS",
                  kind: "succeeded",
                },
                "STATUS_QUERY",
                {
                  feeMinor: said.feeMinor,
                  providerReference: said.providerReference,
                },
                // Paid while the sale was waiting: only the news is late.
                new Date((sale.expiresAt ?? now).getTime() - 1),
              )
            : applySignal(
                tx,
                attempt.id,
                { code: "EXPIRED", kind: "failed" },
                "STATUS_QUERY",
                undefined,
                now,
              ),
        );
      }
      const ended = await withTenant(businessId, (tx) =>
        endUnpaidSale(tx, id, "EXPIRED", { personId: null }, now),
      );
      if (ended) expired++;
      else completed++;
    } catch (error) {
      reportError(error, { businessId, saleId: id }, "sale not expired");
    }
  }
  return { completed, expired };
}
