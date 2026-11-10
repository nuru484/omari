import { Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { shareReceipt, useLocal } from "../../lib/runtime";
import { readSale } from "../../lib/sales";
import { CircleCheck } from "../../ui/icons";
import { Body, Button, Loading, Screen, StatusBadge } from "../../ui/kit";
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
  const sale = useLocal((db) => readSale(db, id));
  if (sale === null) return <Loading label="Opening the sale" />;
  const back = /^\d+$/.test(change) ? Money.fromWire(change) : Money.of(0n);
  const token = sale.receiptToken;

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
        <StatusBadge status="recorded" />
      </View>
      {back > 0n ? (
        <View style={s.change} accessibilityLiveRegion="polite">
          <Text style={s.changeLabel}>Change to give</Text>
          <Text style={s.amount}>{Money.format(back)}</Text>
        </View>
      ) : null}
      {sale.sync === "waiting" ? (
        <Body muted>
          Kept on this phone. It syncs by itself when there is internet.
        </Body>
      ) : null}
      {token ? (
        <Button
          label="Share the receipt"
          tone="secondary"
          onPress={() => {
            void shareReceipt(sale.number, token);
          }}
        />
      ) : null}
      {token && sale.sync === "waiting" ? (
        <Body muted>The receipt's link opens once this sale has synced.</Body>
      ) : null}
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
