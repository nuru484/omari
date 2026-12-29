import { Money, type SaleRow } from "@omari/core";
import { router } from "expo-router";
import { Fragment, useState } from "react";
import { StyleSheet, View } from "react-native";

import { byDay, type ListedSale, merged } from "../../lib/sale-list";
import { manage, sync, useLocal } from "../../lib/runtime";
import { listSales } from "../../lib/sales";
import {
  Body,
  Button,
  Empty,
  Group,
  ListTitle,
  Loading,
  Pills,
  Row,
  Screen,
} from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";
import { toast } from "../../ui/toast";

const open = (sale: ListedSale) => {
  router.push(sale.open ? `/pay/${sale.id}` : `/sale/${sale.id}`);
};

/**
 * UI-SPEC 4.3 item 103: the shop's sales, newest first, a day at a time.
 * A seller sees their own and a manager everyone's, as the server decides;
 * with no network the list is what this phone made.
 */
export default function Sales() {
  const id = useBusiness()?.businessId ?? "";
  const [when, setWhen] = useState<"all" | "today">("today");
  const today = new Date().toISOString().slice(0, 10);
  const phone = useLocal((db) => listSales(db, 200));
  const [older, setOlder] = useState<SaleRow[]>([]);
  const [next, setNext] = useState<null | string>();
  const [busy, setBusy] = useState(false);
  const { data, problem, reload } = useRemote(
    async () => {
      const [page, day] = await Promise.all([
        manage.sales(id, when === "today" ? { date: today } : {}),
        when === "today" ? manage.daySales(id, today) : null,
      ]);
      setOlder([]);
      setNext(page.next);
      return { day, sales: page.sales, when };
    },
    `${id}|${when}|${today}`,
    { again: true, keep: "sales" },
  );

  const fresh = data?.when === when ? data : null;
  const reading = fresh === null && !problem;
  const mine = (phone ?? [])
    .filter((sale) => when === "all" || sale.occurredAt.startsWith(today))
    // Until the shop's list comes, only as many as a page of it: a long
    // list is slow to draw, and is about to be drawn again.
    .slice(0, reading ? 50 : undefined);
  if (phone === null) return <Loading label="Opening your sales" />;
  // Past the first page, only what the pages reached is shown from the phone.
  const list = merged(
    fresh
      ? mine.filter((sale) => sale.sync !== "synced" || sale.payState !== null)
      : mine,
    [...(fresh?.sales ?? []), ...older],
  );
  const total = Money.sum(
    list.filter((sale) => sale.paid).map((sale) => sale.total),
  );
  const count = fresh?.day?.sales ?? list.filter((sale) => sale.paid).length;

  const more = () => {
    if (!next) return;
    setBusy(true);
    manage
      .sales(id, { after: next, ...(when === "today" ? { date: today } : {}) })
      .then(
        (page) => {
          setOlder((held) => [...held, ...page.sales]);
          setNext(page.next);
        },
        () => {
          toast("Could not read more. Try again.", "error");
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Sales"
      onRefresh={async () => {
        await sync();
        await reload();
      }}
    >
      <Pills
        value={when}
        onChange={setWhen}
        options={[
          { label: "Today", value: "today" },
          { label: "Every day", value: "all" },
        ]}
      />
      {fresh || (reading && list.length === 0) ? null : (
        <Body muted>
          {reading
            ? "Made on this phone. Getting the rest."
            : "Only what was made on this phone. Pull down to try again."}
        </Body>
      )}
      {when === "today" && list.length > 0 && !reading ? (
        <View style={s.sum}>
          <Text style={s.count}>
            {`${String(count)} ${count === 1 ? "sale" : "sales"}`}
          </Text>
          <Text style={s.total}>
            {Money.format(fresh?.day ? Money.fromWire(fresh.day.total) : total)}
          </Text>
        </View>
      ) : null}
      {reading && list.length === 0 ? (
        <Loading label="Opening your sales" />
      ) : list.length === 0 ? (
        <Empty text={when === "today" ? "No sales today." : "No sales yet."} />
      ) : (
        byDay(list, new Date()).map(({ day, sales }) => (
          <Fragment key={day}>
            {when === "all" ? <ListTitle>{day}</ListTitle> : null}
            <Group>
              {sales.map((sale) => (
                <Row
                  key={sale.id}
                  title={sale.title}
                  detail={sale.detail}
                  end={Money.format(sale.total)}
                  endNote={sale.status}
                  endTone={sale.tone}
                  onPress={() => {
                    open(sale);
                  }}
                />
              ))}
            </Group>
          </Fragment>
        ))
      )}
      {next ? (
        <Button
          label="Older sales"
          tone="secondary"
          busy={busy}
          onPress={more}
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  sum: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: space.xs,
  },
  count: { fontSize: font.body, color: color.muted },
  total: {
    fontSize: font.title,
    fontWeight: "700",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
});
