import { Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";

import { formatDate, formatTime } from "../../lib/format";
import { payoutGap } from "../../lib/payouts";
import { manage } from "../../lib/runtime";
import {
  Body,
  Empty,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/** UI-SPEC 4.4 item 128: one payout, and the payments it covered. */
export default function Payout() {
  const { id: payoutId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const {
    data: payout,
    problem,
    reload,
  } = useRemote(() => manage.payout(id, payoutId), `${id}|${payoutId}`);
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payout" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (payout === null) return <Loading label="Opening the payout" />;
  const at = new Date(payout.paidAt);

  return (
    <Screen
      title="Payout"
      subtitle={`${formatDate(at)}, ${formatTime(at)}`}
      onBack={back}
    >
      <MoneyLine
        label={`Paid out to ${payout.wallet}`}
        amount={cedis(payout.amount)}
        total
      />
      <MoneyLine label="Customers paid" amount={cedis(payout.gross)} />
      <MoneyLine label="Fees" amount={`-${cedis(payout.fees)}`} />
      {payoutGap(payout) ? <Body>{payoutGap(payout)}</Body> : null}

      <SectionTitle>The payments it covered</SectionTitle>
      {payout.covered.length === 0 ? (
        <Empty text="None that Omari could match. Omari is checking this payout." />
      ) : (
        payout.covered.map((payment) => (
          <MoneyLine
            key={
              payment.sale?.id ?? `${payment.confirmedAt ?? ""}-${payment.net}`
            }
            label={`${payment.sale ? `Sale ${payment.sale.number}` : "A customer paying what they owed"}, paid ${cedis(payment.gross)}`}
            amount={cedis(payment.net)}
          />
        ))
      )}
    </Screen>
  );
}
