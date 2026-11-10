import { Money, type PayState } from "@omari/core";
import { useKeepAwake } from "expo-keep-awake";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, Vibration, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "../../lib/api";
import { openDb } from "../../lib/db/expo";
import { checkPayment } from "../../lib/digital";
import { api, localChanged, PAY_URL, sync, useLocal } from "../../lib/runtime";
import { readSale } from "../../lib/sales";
import { CircleCheck } from "../../ui/icons";
import { Banner, Body, Button, Loading, Screen } from "../../ui/kit";
import { QrCode } from "../../ui/qr";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";

/** Nothing more will happen to these: stop asking. */
const FINAL: readonly PayState[] = ["PAID", "EXPIRED"];
const POLL_MS = 2000;

/**
 * The digital payment moment (UI-SPEC 3.4, items 118 to 122). The phone
 * shows the QR and asks the server every two seconds. Paid comes only from
 * the server's answer and holds until the cashier dismisses it.
 *
 * ponytail: a fixed two-second poll, no push, sound or raised brightness
 * yet (build plan 4.4).
 */
export default function Pay() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sale = useLocal((db) => readSale(db, id));
  const { width } = useWindowDimensions();
  const [offline, setOffline] = useState(false);
  const state = sale?.payState ?? null;
  const settled = state === null || FINAL.includes(state);

  useEffect(() => {
    if (settled) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const next = await checkPayment(await openDb(), api, id);
        if (!current) return;
        setOffline(false);
        if (next !== state) localChanged();
      } catch (error) {
        if (!current) return;
        setOffline(error instanceof ApiError && error.code === "OFFLINE");
      }
      timer = setTimeout(() => void ask(), POLL_MS);
    };
    timer = setTimeout(() => void ask(), POLL_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id, settled, state]);

  useEffect(() => {
    if (state !== "PAID") return;
    Vibration.vibrate(200);
    // Brings down the stock the server deducted.
    void sync();
  }, [state]);

  if (sale === null || state === null)
    return <Loading label="Opening the sale" />;
  const amount = Money.format(Money.fromWire(sale.total));
  const done = () => {
    router.dismissTo("/sell");
  };

  if (state === "PAID")
    return (
      <SafeAreaView style={s.paid}>
        <View
          style={s.paidBody}
          accessibilityLiveRegion="assertive"
          accessibilityLabel={`Paid. ${amount}. Sale ${sale.number}`}
        >
          <CircleCheck size={96} color={color.onPrimary} />
          <Text style={s.paidWord}>Paid</Text>
          <Text style={s.paidAmount}>{amount}</Text>
          <Text style={s.paidNumber}>{sale.number}</Text>
        </View>
        <View style={s.paidFooter}>
          <Button label="Done" tone="secondary" onPress={done} />
        </View>
      </SafeAreaView>
    );

  const qr = Math.min(width - space.lg * 2, 420);
  return (
    <Screen
      title={state === "EXPIRED" ? "Sale expired" : "Waiting for payment"}
      onBack={done}
      footer={
        <Button
          label={state === "EXPIRED" ? "New sale" : "Close"}
          tone={state === "EXPIRED" ? "primary" : "secondary"}
          onPress={done}
        />
      }
    >
      {offline ? (
        <Banner
          tone="offline"
          text="No internet. Omari will check again when it returns."
        />
      ) : null}
      {state === "WAITING" ? (
        <Banner
          tone="warning"
          text="Checking this payment. Do not hand over goods yet."
        />
      ) : null}
      {state === "FAILED" ? (
        <Banner
          tone="danger"
          text="The payment did not go through. The customer can try again on their phone, or pay another way."
        />
      ) : null}
      <View style={s.center}>
        <Text style={s.amount}>{amount}</Text>
        {state === "EXPIRED" ? (
          <Body muted>
            This sale ran out of time and nothing was paid. Start a new sale if
            the customer still wants to buy.
          </Body>
        ) : (
          <>
            {state === "WAITING" ? null : (
              <QrCode size={qr} value={`${PAY_URL}/${sale.payToken ?? ""}`} />
            )}
            <Text style={s.number}>{sale.number}</Text>
            <Body muted>
              {state === "WAITING"
                ? "The customer is approving on their phone."
                : "Waiting for the customer. Ask them to scan this code with their phone camera."}
            </Body>
          </>
        )}
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  center: { alignItems: "center", gap: space.md },
  amount: { fontSize: font.hero, fontWeight: "700", color: color.text },
  number: { fontFamily: "monospace", fontSize: font.body, color: color.text },
  paid: { flex: 1, backgroundColor: color.paid },
  paidBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    padding: space.xl,
  },
  paidWord: { fontSize: 48, fontWeight: "700", color: color.onPrimary },
  paidAmount: {
    fontSize: font.hero,
    fontWeight: "700",
    color: color.onPrimary,
  },
  paidNumber: {
    fontFamily: "monospace",
    fontSize: font.body,
    color: color.onPrimary,
  },
  paidFooter: { padding: space.lg },
});
