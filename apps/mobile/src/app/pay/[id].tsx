import { methodWord, Money, type SalePaymentView } from "@omari/core";
import { useKeepAwake } from "expo-keep-awake";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, Vibration, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "../../lib/api";
import { failureCode, failureText } from "../../lib/auth-form";
import { cancelDigitalSale, paymentView, pollDelay } from "../../lib/digital";
import { formatTime } from "../../lib/format";
import {
  api,
  local,
  localChanged,
  PAY_URL,
  sync,
  useLocal,
} from "../../lib/runtime";
import { readSale } from "../../lib/sales";
import { confirm } from "../../ui/confirm";
import { CircleCheck } from "../../ui/icons";
import { Banner, Body, Button, Loading, Screen } from "../../ui/kit";
import { QrCode } from "../../ui/qr";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";

/**
 * The digital payment moment (UI-SPEC 3.4, items 118 to 123). The phone
 * shows the QR and the sale's code, and asks the server every two seconds
 * for two minutes, then every ten. Paid comes only from the server's
 * answer and holds until the cashier dismisses it. A sale that was not
 * paid says what to hand back. Cancelling is refused while a payment is in
 * progress.
 *
 * ponytail: no push yet, so the screen must be open to hear of a payment;
 * no sound or raised brightness. Push arrives with notifications.
 */
export default function Pay() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sale = useLocal((db) => readSale(db, id));
  const { width } = useWindowDimensions();
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState<null | SalePaymentView>(null);
  const [cancelling, setCancelling] = useState(false);
  const [problem, setProblem] = useState<string>();
  const state = view?.state ?? sale?.payState ?? null;
  // Nothing more will happen to these: stop asking.
  const settled = state === "PAID" || state === "EXPIRED";

  useEffect(() => {
    if (settled && view) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const ask = async () => {
      let done = false;
      try {
        const next = await local((db) => paymentView(db, api, id));
        if (!current) return;
        setOffline(false);
        setView(next);
        done = next.state === "PAID" || next.state === "EXPIRED";
        if (done) localChanged();
      } catch (error) {
        if (!current) return;
        setOffline(error instanceof ApiError && error.code === "OFFLINE");
      }
      if (!done)
        timer = setTimeout(() => void ask(), pollDelay(Date.now() - started));
    };
    void ask();
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // Asked again from scratch only when the sale changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (state !== "PAID") return;
    Vibration.vibrate(200);
    // Brings down the stock the server deducted.
    void sync();
  }, [state]);

  if (sale === null || state === null)
    return <Loading label="Opening the sale" />;
  const amount = Money.format(Money.fromWire(view?.amount ?? sale.total));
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

  const cancel = async () => {
    const sure = await confirm({
      title: "Cancel this sale?",
      body: "The customer can no longer pay it, and the items go back on sale. Anything you were handed for it goes back to the customer.",
      confirm: "Cancel the sale",
      cancel: "Keep waiting",
    });
    if (!sure) return;
    setCancelling(true);
    setProblem(undefined);
    local((db) => cancelDigitalSale(db, api, id))
      .then(
        (next) => {
          setView(next);
          localChanged();
        },
        (error: unknown) => {
          setProblem(
            failureCode(error) === "ATTEMPT_IN_PROGRESS"
              ? "A payment is in progress, so this sale cannot be cancelled yet. Wait for it to finish: the customer may be approving it now."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setCancelling(false);
      });
  };

  const expired = state === "EXPIRED";
  const giveBack = view?.giveBack ?? [];
  const qr = Math.min(width - space.lg * 2, 420);
  return (
    <Screen
      title={expired ? "Sale not paid" : "Waiting for payment"}
      onBack={done}
      footer={
        <Button
          label={expired ? "New sale" : "Close"}
          tone={expired ? "primary" : "secondary"}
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
      {problem ? <Banner tone="danger" text={problem} /> : null}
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
        {expired ? (
          <>
            <Body muted>
              This sale ran out of time or was cancelled, and nothing was paid
              by mobile money. Start a new sale if the customer still wants to
              buy.
            </Body>
            {giveBack.map((tender) => (
              <Banner
                key={tender.method}
                tone="warning"
                text={
                  tender.method === "CREDIT"
                    ? `Nothing was put on credit: the ${Money.format(Money.fromWire(tender.amount))} was not charged.`
                    : `Give the customer back ${Money.format(Money.fromWire(tender.amount))} (${methodWord(tender.method).toLowerCase()}).`
                }
              />
            ))}
          </>
        ) : (
          <>
            {state === "WAITING" ? null : (
              <QrCode size={qr} value={`${PAY_URL}/${sale.payToken ?? ""}`} />
            )}
            <Text style={s.number}>{sale.number}</Text>
            {view?.saleCode ? (
              <Text
                style={s.number}
                accessibilityLabel={`Sale code ${view.saleCode.split("").join(" ")}`}
              >{`Sale code ${view.saleCode}`}</Text>
            ) : null}
            <Body muted>
              {state === "WAITING"
                ? "The customer is approving on their phone."
                : "Waiting for the customer. Ask them to scan this code with their phone camera."}
            </Body>
            {/* UI-SPEC item 118: a customer with no smartphone dials instead. */}
            {state !== "WAITING" && view?.ussd && view.saleCode ? (
              <Body>{`No smartphone? They dial ${view.ussd.dial}, enter shop code ${view.ussd.shopCode}, choose 1, then sale code ${view.saleCode}.`}</Body>
            ) : null}
            {view?.expiresAt ? (
              <Body
                muted
              >{`It waits until ${formatTime(new Date(view.expiresAt))}.`}</Body>
            ) : null}
            <Button
              label="Cancel this sale"
              tone="text"
              busy={cancelling}
              onPress={() => {
                void cancel();
              }}
            />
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
