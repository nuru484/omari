"use client";

import type { MembershipView, PayoutRow } from "@omari/core";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { ListState, Pager, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { usePayoutQuery, usePayoutsQuery } from "@/redux/payments-api";

const count = (payments: number) =>
  `${String(payments)} ${payments === 1 ? "payment" : "payments"}`;

/** What reached the wallet against what its payments came to, said only when they differ. */
const difference = (payout: PayoutRow): null | string => {
  const gap = BigInt(payout.amount) - BigInt(payout.expected);
  if (gap === 0n) return null;
  return gap < 0n
    ? `${money((0n - gap).toString())} less than its payments come to. Omari is checking.`
    : `${money(gap.toString())} more than its payments come to. Omari is checking.`;
};

/** A figure with what it is, large enough to read at a glance. */
function Figure({
  help,
  label,
  value,
}: {
  help: string;
  label: string;
  value: string;
}) {
  return (
    <div className="bg-card grid gap-1 rounded-lg border p-4">
      <p className="type-help">{label}</p>
      <p className="text-2xl font-bold [overflow-wrap:anywhere]">{value}</p>
      <p className="type-help">{help}</p>
    </div>
  );
}

/**
 * UI-SPEC 4.4 item 148: what the payment provider has paid into the
 * business's wallet, payout by payout, and above it what customers have
 * paid that has not arrived yet. Paid and paid out are never one word.
 */
export function Payouts({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const [after, setAfter] = useState<string>();
  const payouts = usePayoutsQuery({ businessId, ...(after ? { after } : {}) });
  const data = payouts.data;
  const rows = data?.payouts ?? [];
  const base = `/app/b/${businessId}/payouts`;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title">Payouts</h1>
        <p className="type-help max-w-prose">
          When a customer pays by mobile money, the sale is Paid at once. The
          money reaches your wallet later, in a payout from the payment
          provider. This page shows what has arrived and what is still on its
          way.
        </p>
      </div>
      <ListState
        error={payouts.error}
        loading={payouts.isLoading}
        onRetry={() => void payouts.refetch()}
      />
      {data ? (
        <>
          <div className="grid gap-3 @container sm:grid-cols-2 sm:max-w-3xl">
            <Figure
              label="Payout pending"
              value={money(data.pending.amount)}
              help={`${count(data.pending.payments)} paid by customers and on the way to your wallet, after fees.`}
            />
            {data.checking.payments > 0 ? (
              <Figure
                label="Payout being checked"
                value={money(data.checking.amount)}
                help={`${count(data.checking.payments)} whose payout is late or short. Omari is checking with the payment provider. The sales stand.`}
              />
            ) : null}
          </div>
          {rows.length === 0 ? (
            <p className="type-help">
              {after
                ? "No older payouts."
                : "No payout has arrived yet. The first shows here once the payment provider pays your wallet."}
            </p>
          ) : (
            <>
              <ul className="grid gap-3 @[50rem]/main:hidden">
                {rows.map((payout) => (
                  <li key={payout.id} className="grid gap-1 border-b pb-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link
                        href={`${base}/${payout.id}`}
                        className="type-body min-w-0 font-semibold underline underline-offset-4"
                      >
                        {when(payout.paidAt)}
                      </Link>
                      <span className="type-body flex-none font-semibold">
                        {money(payout.amount)}
                      </span>
                    </div>
                    <p className="type-help">
                      {count(payout.payments)}. Customers paid{" "}
                      {money(payout.gross)}, fees {money(payout.fees)}
                    </p>
                    <p className="text-success type-help font-semibold">
                      Paid out
                    </p>
                    {difference(payout) ? (
                      <p className="type-help">{difference(payout)}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
              <Table className="hidden @[50rem]/main:table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Paid out</TableHead>
                    <TableHead className="text-right">Payments</TableHead>
                    <TableHead className="text-right">Customers paid</TableHead>
                    <TableHead className="text-right">Fees</TableHead>
                    <TableHead className="text-right">To your wallet</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((payout) => (
                    <TableRow key={payout.id}>
                      <TableCell className="whitespace-normal">
                        <Link
                          href={`${base}/${payout.id}`}
                          className="font-semibold whitespace-nowrap underline underline-offset-4"
                        >
                          {when(payout.paidAt)}
                        </Link>
                        {difference(payout) ? (
                          <p className="type-help">{difference(payout)}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        {payout.payments}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {money(payout.gross)}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {money(payout.fees)}
                      </TableCell>
                      <TableCell className="text-right font-semibold whitespace-nowrap">
                        {money(payout.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
          <Pager
            after={after}
            busy={payouts.isFetching}
            next={data.next}
            onPage={setAfter}
            words={{ first: "Newest payouts", more: "Older payouts" }}
          />
        </>
      ) : null}
    </section>
  );
}

/** One payout, with the payments it covered (item 148, detail). */
export function PayoutRecord({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const { payoutId } = useParams<{ payoutId: string }>();
  const found = usePayoutQuery({ businessId, payoutId });
  const payout = found.data;
  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href={`/app/b/${businessId}/payouts`}
          className="type-help w-fit hover:underline"
        >
          Back to payouts
        </Link>
        <h1 className="type-page-title">Payout</h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {payout ? (
        <>
          <div className="grid gap-1">
            <p className="text-3xl font-bold">{money(payout.amount)}</p>
            <p className="type-body">
              Paid out {when(payout.paidAt)} to wallet {payout.wallet}
            </p>
            <p className="type-help">
              {count(payout.payments)}. Customers paid {money(payout.gross)},
              fees {money(payout.fees)}
            </p>
            {difference(payout) ? (
              <p className="type-body">{difference(payout)}</p>
            ) : null}
          </div>
          <div className="grid gap-2">
            <h2 className="type-section-title">The payments it covered</h2>
            {payout.covered.length === 0 ? (
              <p className="type-help">
                None that Omari could match. Omari is checking this payout.
              </p>
            ) : (
              <ul className="grid gap-3 sm:max-w-xl">
                {payout.covered.map((payment) => (
                  <li
                    key={
                      payment.sale?.id ??
                      `${payment.confirmedAt ?? ""}-${payment.net}`
                    }
                    className="grid gap-1 border-b pb-3"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      {payment.sale ? (
                        <Link
                          href={`/app/b/${businessId}/sales/${payment.sale.id}`}
                          className="type-identifier min-w-0 font-semibold underline underline-offset-4"
                        >
                          {payment.sale.number}
                        </Link>
                      ) : (
                        <span className="type-body min-w-0 font-semibold">
                          A customer paying what they owed
                        </span>
                      )}
                      <span className="type-body flex-none font-semibold">
                        {money(payment.net)}
                      </span>
                    </div>
                    <p className="type-help">
                      Customer paid {money(payment.gross)}, fees{" "}
                      {money(payment.fees)}
                      {payment.confirmedAt
                        ? `. Paid ${when(payment.confirmedAt)}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
