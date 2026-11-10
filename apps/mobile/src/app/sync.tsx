import { ERRORS, isErrorCode, Money } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { router } from "expo-router";
import { View } from "react-native";

import { LAST_SYNC, sellingStopped } from "../lib/counter";
import { getMeta } from "../lib/db/schema";
import { formatDate, formatTime } from "../lib/format";
import { sync, useLocal, useSync } from "../lib/runtime";
import { attentionSales, countQueued, oldestQueued } from "../lib/sales";
import {
  Banner,
  Body,
  Button,
  Empty,
  Loading,
  SaleRow,
  Screen,
  SectionTitle,
  StatusBadge,
} from "../ui/kit";

const when = (iso: string) => {
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};

/** What a person does about a sale the server did not simply take. */
function whatToDo(sale: { rejectCode: null | string; sync: string }): string {
  if (sale.sync === "held")
    return "The server is keeping it for a manager to accept on the web. Nothing to do on this phone.";
  const why =
    sale.rejectCode && isErrorCode(sale.rejectCode)
      ? ERRORS[sale.rejectCode].message
      : "The server did not take it.";
  return `${why} Show it to your manager: it is on their Needs attention list on the web.`;
}

/**
 * UI-SPEC 4.3 items 110 and 111: where this phone stands with the server.
 * What still waits and since when, when it last synced, a way to sync now,
 * and the sales a person must look at, each with what to do.
 */
export default function SyncStatus() {
  const state = useSync();
  const online = useNetInfo().isConnected !== false;
  const held = useLocal(async (db) => ({
    attention: await attentionSales(db),
    last: await getMeta(db, LAST_SYNC),
    oldest: await oldestQueued(db),
    stopped: await sellingStopped(db),
    waiting: await countQueued(db),
  }));
  if (held === null) return <Loading label="Checking this phone" />;

  return (
    <Screen
      title="Sync"
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
      footer={
        <Button
          label="Sync now"
          busy={state.running}
          disabledReason={online ? undefined : "There is no internet."}
          onPress={() => {
            void sync();
          }}
        />
      }
    >
      {held.stopped ? (
        <Banner
          tone="warning"
          text="This phone has been offline too long, so selling has stopped. One sync starts it again."
        />
      ) : null}
      {state.error && state.error !== "OFFLINE" ? (
        <Banner
          tone="danger"
          text={
            isErrorCode(state.error)
              ? ERRORS[state.error].message
              : "The last sync did not finish. Try again."
          }
        />
      ) : null}
      <SectionTitle>Waiting on this phone</SectionTitle>
      <Body>
        {held.waiting === 0
          ? "Nothing. The server has everything this phone has done."
          : `${String(held.waiting)} ${held.waiting === 1 ? "sale or change" : "sales or changes"}, the oldest from ${held.oldest ? when(held.oldest) : "earlier"}. They are kept until the server has them.`}
      </Body>
      <Body muted>
        {held.last
          ? `Last synced ${when(held.last)}.`
          : "This phone has not finished a sync yet."}
      </Body>

      <SectionTitle>Needs attention</SectionTitle>
      {held.attention.length === 0 ? (
        <Empty text="Nothing needs a look." />
      ) : (
        held.attention.map((sale) => (
          <View key={sale.id}>
            <SaleRow
              number={sale.number}
              amount={Money.format(Money.fromWire(sale.total))}
              time={when(sale.occurredAt)}
              onPress={() => {
                router.push(`/sale/${sale.id}`);
              }}
            >
              <StatusBadge
                status={sale.sync === "held" ? "held" : "attention"}
              />
            </SaleRow>
            <Body muted>{whatToDo(sale)}</Body>
          </View>
        ))
      )}
    </Screen>
  );
}
