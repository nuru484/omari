import { Money } from "@omari/core";
import * as Print from "expo-print";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";

import { formatDate, formatTime } from "../lib/format";
import { api, PAY_URL } from "../lib/runtime";
import { readShopQr, shopLink } from "../lib/shop-qr";
import { posterHtml } from "../lib/shop-poster";
import { Printer, Share2 } from "../ui/icons";
import { Button, Group, Loading, Row, Screen, SectionTitle } from "../ui/kit";
import { LoadProblem, useRemote } from "../ui/manage";
import { share } from "../ui/share";
import { QrCode } from "../ui/qr";
import { Text } from "../ui/text";
import { color, font, space } from "../ui/theme";

/**
 * UI-SPEC 4.3: the branch's own QR. A customer scans it from this screen
 * or from the printed sticker, types the amount and pays; what they paid
 * then waits here until someone says what it was for (S7). Print gives
 * a poster to paste on the counter; replacing the code is the web's.
 */
export default function ShopQrScreen() {
  const { width } = useWindowDimensions();
  const [printing, setPrinting] = useState(false);
  const { data, problem, reload } = useRemote(
    () => readShopQr(api),
    "shop-qr",
    { again: true, keep: "shop-qr" },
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
  if (data === null) return <Loading kind="qr" label="Opening the shop's QR" />;

  const { code, unexplained } = data;
  const print = async () => {
    setPrinting(true);
    try {
      await Print.printAsync({
        html: posterHtml(code, shopLink(PAY_URL, code)),
      });
    } catch {
      // Closing the print window without printing also ends here on an iPhone.
    } finally {
      setPrinting(false);
    }
  };
  return (
    <Screen
      ground="grey"
      title="Shop QR"
      subtitle={code.branchName}
      onBack={back}
      onRefresh={reload}
      footer={
        <Button
          icon={Printer}
          label="Print"
          busy={printing}
          onPress={() => void print()}
        />
      }
    >
      <View style={s.code}>
        <QrCode
          size={Math.min(width - space.lg * 2, 320)}
          value={shopLink(PAY_URL, code)}
        />
        <Text style={s.name}>{code.businessName}</Text>
        <Text style={s.serial}>Code {code.serial}</Text>
        <Text style={s.words}>Customers scan this to pay.</Text>
      </View>
      <Button
        icon={Share2}
        label="Share"
        tone="secondary"
        onPress={() => {
          share({
            link: shopLink(PAY_URL, code),
            title: "Share your shop's link",
            words: `Pay ${code.businessName} by mobile money:`,
          });
        }}
      />
      {code.ussd ? (
        <Text
          style={s.words}
        >{`No smartphone? They dial ${code.ussd.dial}, enter shop code ${code.ussd.shopCode}, choose 2, then the amount.`}</Text>
      ) : null}

      {unexplained.length === 0 ? null : (
        <>
          <SectionTitle>What were these for?</SectionTitle>
          <Group>
            {unexplained.map((sale) => {
              const at = new Date(sale.occurredAt);
              return (
                <Row
                  key={sale.id}
                  title={Money.format(Money.fromWire(sale.total))}
                  detail={`${formatDate(at)}, ${formatTime(at)}`}
                  onPress={() => {
                    router.push(`/sale/attach?id=${sale.id}`);
                  }}
                />
              );
            })}
          </Group>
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
  words: {
    color: color.muted,
    fontSize: font.body,
    lineHeight: 24,
    textAlign: "center",
  },
});
