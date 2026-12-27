import { Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";

import { formatDate, formatTime } from "../../lib/format";
import { payoutGap } from "../../lib/payouts";
import { manage } from "../../lib/runtime";
import { Dashes, Facts, Head, Heading, Slip } from "../../ui/detail";
import { Landmark } from "../../ui/icons";
import { Banner, Empty, Group, Loading, Row, Screen } from "../../ui/kit";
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
  } = useRemote(() => manage.payout(id, payoutId), `${id}|${payoutId}`, {
    keep: "payout",
  });
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payout" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (payout === null)
    return <Loading kind="detail" label="Opening the payout" />;
  const at = new Date(payout.paidAt);

  return (
    <Screen
      quiet
      ground="grey"
      title="Payout"
      subtitle={`${formatDate(at)}, ${formatTime(at)}`}
      onBack={back}
    >
      <Head
        icon={Landmark}
        title={cedis(payout.amount)}
        subtitle={`To ${payout.wallet}`}
        badge={{ text: "Paid out", tone: "good" }}
      />
      <Slip>
        <Facts
          rows={[
            ["Customers paid", cedis(payout.gross)],
            ["Fees", `-${cedis(payout.fees)}`],
            ["Paid out", cedis(payout.amount)],
          ]}
        />
        <Dashes />
        {payoutGap(payout) ? (
          <Banner tone="warning" text={payoutGap(payout) ?? ""} />
        ) : null}
        <Heading>Payments in it</Heading>
        {payout.covered.length === 0 ? (
          <Empty text="None that Omari could match. Omari is checking this payout." />
        ) : (
          <Group>
            {payout.covered.map((payment) => {
              const { sale } = payment;
              return (
                <Row
                  key={
                    sale?.id ?? `${payment.confirmedAt ?? ""}-${payment.net}`
                  }
                  title={sale ? `Sale ${sale.number}` : "Credit paid back"}
                  detail={`Customer paid ${cedis(payment.gross)}`}
                  end={cedis(payment.net)}
                  {...(sale
                    ? {
                        onPress: () => {
                          router.push(`/sale/${sale.id}`);
                        },
                      }
                    : {})}
                />
              );
            })}
          </Group>
        )}
      </Slip>
    </Screen>
  );
}
