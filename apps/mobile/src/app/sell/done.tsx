import { Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { saleDetail } from "../../lib/counter";
import { RECEIPT_URL, useLocal, useShop } from "../../lib/runtime";
import { fromPhone } from "../../lib/shown-sale";
import { CircleCheck } from "../../ui/icons";
import { Button, Loading, Screen } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { shareReceiptPdf } from "../../ui/receipt";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";

/**
 * UI-SPEC 4.3 item 100: the sale is complete. The amount, the change to
 * hand back in large type, and New sale as the main action.
 */
export default function SaleComplete() {
  const { change = "0", id = "" } = useLocalSearchParams<{
    change?: string;
    id?: string;
  }>();
  const shop = useShop();
  const brand = useBusiness()?.brand;
  const held = useLocal((db) => saleDetail(db, id));
  if (held === null) return <Loading kind="detail" label="Opening the sale" />;
  const { sale } = held;
  const back = /^\d+$/.test(change) ? Money.fromWire(change) : Money.of(0n);

  return (
    <Screen
      title="Sale complete"
      footer={
        <Button
          label="New sale"
          onPress={() => {
            router.dismissTo("/sell");
          }}
        />
      }
    >
      <View style={s.centre}>
        <CircleCheck size={56} color={color.paid} />
        <Text style={s.amount}>{Money.format(Money.fromWire(sale.total))}</Text>
        <Text style={s.number}>{`Sale ${sale.number}`}</Text>
      </View>
      {back > 0n ? (
        <View style={s.change} accessibilityLiveRegion="polite">
          <Text style={s.changeLabel}>Change to give</Text>
          <Text style={s.amount}>{Money.format(back)}</Text>
        </View>
      ) : null}
      <Button
        label="Share receipt"
        tone="secondary"
        onPress={() => {
          void shareReceiptPdf(
            fromPhone(held, shop, RECEIPT_URL).receipt,
            brand,
          );
        }}
      />
      <Button
        label="See this sale"
        tone="text"
        onPress={() => {
          router.push(`/sale/${sale.id}`);
        }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  amount: { color: color.text, fontSize: font.hero, fontWeight: "700" },
  centre: { alignItems: "center", gap: space.sm, paddingVertical: space.xl },
  change: {
    alignItems: "center",
    backgroundColor: color.surface,
    borderColor: color.line,
    borderRadius: 6,
    borderWidth: 1,
    gap: space.xs,
    padding: space.lg,
  },
  changeLabel: { color: color.muted, fontSize: font.body },
  number: { color: color.muted, fontSize: font.section },
});
