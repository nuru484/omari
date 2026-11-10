import { Money } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { formatDate, formatTime } from "../lib/format";
import { api, PAY_URL } from "../lib/runtime";
import { readShopQr, shopLink } from "../lib/shop-qr";
import {
  Body,
  Empty,
  Loading,
  SaleRow,
  Screen,
  SectionTitle,
  StatusBadge,
} from "../ui/kit";
import { LoadProblem, useRemote } from "../ui/manage";
import { QrCode } from "../ui/qr";
import { Text } from "../ui/text";
import { color, font, space } from "../ui/theme";

/**
 * UI-SPEC 4.3: the branch's own QR. A customer scans it from this screen
 * or from the printed sticker, types the amount and pays; what they paid
 * then waits here until someone says what it was for (S7). Printing and
 * replacing the code are the web's.
 */
export default function ShopQrScreen() {
  const { width } = useWindowDimensions();
  const { data, problem, reload } = useRemote(() => readShopQr(api), "shop-qr");
  // Coming back from attaching products shows one fewer waiting.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Shop QR" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (data === null) return <Loading label="Opening the shop's QR" />;

  const { code, unexplained } = data;
  return (
    <Screen
      title="Shop QR"
      subtitle={code.branchName}
      onBack={back}
      onRefresh={reload}
    >
      <View style={s.code}>
        <QrCode
          size={Math.min(width - space.lg * 2, 320)}
          value={shopLink(PAY_URL, code)}
        />
        <Text style={s.name}>{code.businessName}</Text>
        <Text style={s.serial}>Code {code.serial}</Text>
      </View>
      <Body muted>
        The customer scans this with their phone camera, types the amount and
        approves it with their mobile money PIN. Print the same code from Omari
        on the web to stick at your counter.
      </Body>
      {code.ussd ? (
        <Body>{`No smartphone? They dial ${code.ussd.dial}, enter shop code ${code.ussd.shopCode}, choose 2, then the amount.`}</Body>
      ) : null}

      <SectionTitle>Paid, waiting for details</SectionTitle>
      {unexplained.length === 0 ? (
        <Empty text="Nothing is waiting. A payment from this QR shows here once the customer has paid." />
      ) : (
        <>
          <Body muted>
            Tap a payment to say what it was for. Its goods leave your stock
            then.
          </Body>
          {unexplained.map((sale) => {
            const at = new Date(sale.occurredAt);
            return (
              <SaleRow
                key={sale.id}
                number={sale.number}
                amount={Money.format(Money.fromWire(sale.total))}
                time={`${formatDate(at)}, ${formatTime(at)}`}
                onPress={() => {
                  router.push(`/sale/attach?id=${sale.id}`);
                }}
              >
                <StatusBadge status="confirmed" />
              </SaleRow>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  code: { alignItems: "center", gap: space.sm, paddingVertical: space.md },
  name: {
    color: color.text,
    fontSize: font.body,
    fontWeight: "700",
    textAlign: "center",
  },
  serial: { color: color.muted, fontSize: font.small },
});
