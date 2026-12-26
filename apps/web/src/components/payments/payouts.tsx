"use client";

import { PageBody } from "@/components/page-skeletons";
import {
  type MembershipView,
  PAYMENT_PROVIDER_WORDS,
  type PayoutRow,
} from "@omari/core";

import Link from "next/link";
import { usePageSize } from "@/hooks/use-page-size";
import { useParams } from "next/navigation";
import { useState } from "react";

import { Landmark } from "lucide-react";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { ListState, Pager, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
  const limit = usePageSize();
  const payouts = usePayoutsQuery({
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const data = payouts.data;
  const rows = data?.payouts ?? [];
  const base = `/app/b/${businessId}/payouts`;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Payouts</h1>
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
        skeleton={<PageBody of="payouts" />}
      />
      {data ? (
        <>
          {data.own ? (
            <Alert>
              <AlertTitle>
                New payments go to your own {PAYMENT_PROVIDER_WORDS[data.own]}{" "}
                account
              </AlertTitle>
              <AlertDescription>
                Follow their payouts in {PAYMENT_PROVIDER_WORDS[data.own]}. This
                page shows what came through Omari.
              </AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-3 @container sm:grid-cols-2">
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
                  <li key={payout.id} className="list-line grid gap-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link
                        href={`${base}/${payout.id}`}
                        className="type-body min-w-0 font-medium underline-offset-4 hover:underline"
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
            shown={rows.length}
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
      <BackTo href={`/app/b/${businessId}/payouts`} />
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="payouts/:id" />}
      />
      {payout ? (
        <RecordPage
          icon={Landmark}
          title={money(payout.amount)}
          badge={<Badge variant="paid">Paid out</Badge>}
          subtitle={when(payout.paidAt)}
          facts={[
            ["Customers paid", money(payout.gross)],
            ["Fees", money(payout.fees)],
            ["Payments", String(payout.payments)],
            ["To wallet", payout.wallet],
          ]}
          note={difference(payout)}
        >
          <Part title="The payments it covered">
            {payout.covered.length === 0 ? (
              <p className="type-help">
                None that Omari could match. Omari is checking this payout.
              </p>
            ) : (
              <ul className="grid gap-3">
                {payout.covered.map((payment) => (
                  <li
                    key={
                      payment.sale?.id ??
                      `${payment.confirmedAt ?? ""}-${payment.net}`
                    }
                    className="list-line grid gap-1"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      {payment.sale ? (
                        <Link
                          href={`/app/b/${businessId}/sales/${payment.sale.id}`}
                          className="type-identifier min-w-0 font-medium underline-offset-4 hover:underline"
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
          </Part>
        </RecordPage>
      ) : null}
    </section>
  );
}
