import { Money } from "@omari/core";
import { router } from "expo-router";

import { formatDate, formatTime } from "../../lib/format";
import { payoutGap } from "../../lib/payouts";
import { manage } from "../../lib/runtime";
import {
  Banner,
  Body,
  Empty,
  Loading,
  MoneyLine,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const count = (payments: number) =>
  `${String(payments)} ${payments === 1 ? "payment" : "payments"}`;
const when = (iso: string) => {
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};

/**
 * UI-SPEC 4.4 item 127: what the payment provider has paid into the
 * wallet, payout by payout, under what customers have paid that has not
 * arrived yet. Paid is never shown as paid out.
 */
export default function Payouts() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(() => manage.payouts(id), id);
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payouts" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (data === null) return <Loading label="Opening your payouts" />;

  return (
    <Screen title="Payouts" onBack={back} onRefresh={reload}>
      <Body muted>
        A sale is Paid as soon as the customer pays by mobile money. The money
        reaches your wallet later, in a payout.
      </Body>
      <MoneyLine
        label={`Payout pending, ${count(data.pending.payments)}`}
        amount={cedis(data.pending.amount)}
        total
      />
      {data.checking.payments > 0 ? (
        <>
          <MoneyLine
            label={`Payout being checked, ${count(data.checking.payments)}`}
            amount={cedis(data.checking.amount)}
          />
          <Banner
            tone="info"
            text="A payout is late or short. Omari is checking with the payment provider. The sales stand, and you do not need to do anything."
          />
        </>
      ) : null}

      <SectionTitle>Paid out</SectionTitle>
      {data.payouts.length === 0 ? (
        <Empty text="No payout has arrived yet. The first shows here once the payment provider pays your wallet." />
      ) : (
        data.payouts.map((payout) => (
          <Row
            key={payout.id}
            title={`${cedis(payout.amount)}, ${when(payout.paidAt)}`}
            detail={
              payoutGap(payout) ??
              `${count(payout.payments)}. Customers paid ${cedis(payout.gross)}, fees ${cedis(payout.fees)}`
            }
            onPress={() => {
              router.push(`/manage/payout?id=${payout.id}`);
            }}
          />
        ))
      )}
      {data.next ? (
        <Body muted>
          The latest 50 payouts. Older ones are in Omari on the web.
        </Body>
      ) : null}
    </Screen>
  );
}
