import { Money, Quantity } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { openDb } from "../lib/db/expo";
import { localChanged, sync, useLocal, useShop } from "../lib/runtime";
import { listVariants, recordCashSale, type Variant } from "../lib/sales";
import { confirm } from "../ui/confirm";
import { Banknote } from "../ui/icons";
import { Button, Empty, Loading, ProductRow, Screen } from "../ui/kit";
import { toast } from "../ui/toast";

const price = (variant: Variant) => Money.format(Money.fromWire(variant.price));

function stockLine(variant: Variant): { text: string; negative: boolean } {
  const onHand = BigInt(variant.onHand);
  if (onHand < 0n) return { negative: true, text: "Check this item" };
  if (onHand === 0n) return { negative: false, text: "None in stock" };
  return {
    negative: false,
    text: `${Quantity.format(Quantity.of(onHand))} in stock`,
  };
}

/** The walking skeleton's counter: tap to add, then take cash (build plan 0.8). */
export default function Sell() {
  const shop = useShop();
  const variants = useLocal(listVariants);
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  const change = (id: string, by: number) => {
    setBasket((current) => {
      const count = Math.max(0, (current[id] ?? 0) + by);
      const { [id]: _removed, ...rest } = current;
      return count === 0 ? rest : { ...rest, [id]: count };
    });
  };
  const total = Money.sum(
    (variants ?? []).map((variant) =>
      Money.times(
        Money.fromWire(variant.price),
        Quantity.of(BigInt(basket[variant.id] ?? 0) * 1000n),
      ),
    ),
  );
  const items = Object.values(basket).reduce((sum, count) => sum + count, 0);

  async function takeCash() {
    if (!shop) return;
    const ok = await confirm({
      title: `Record ${Money.format(total)} as cash?`,
      body: "Take the cash first. This adds to today's cash total.",
      confirm: "Record cash",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const sale = await recordCashSale(
        await openDb(),
        shop.deviceCode,
        Object.entries(basket).map(([variantId, count]) => ({
          quantity: String(count * 1000),
          variantId,
        })),
      );
      setBasket({});
      localChanged();
      toast(`Sale ${sale.number} recorded`);
      void sync();
    } catch {
      toast(
        "Could not record the sale. Nothing was saved. Try again.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  }

  if (variants === null) return <Loading label="Opening your products" />;
  return (
    <Screen
      title="Sell"
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
      footer={
        <Button
          icon={Banknote}
          label={items === 0 ? "Cash" : `Cash ${Money.format(total)}`}
          busy={saving}
          disabledReason={items === 0 ? "Tap a product to add it." : undefined}
          onPress={() => {
            void takeCash();
          }}
        />
      }
    >
      {variants.length === 0 ? (
        <Empty text="No products on this phone yet. Pull down to sync when you are online." />
      ) : (
        variants.map((variant) => {
          const stock = stockLine(variant);
          return (
            <ProductRow
              key={variant.id}
              name={variant.name}
              price={price(variant)}
              stock={stock.text}
              stockTone={stock.negative ? "negative" : "normal"}
              count={basket[variant.id] ?? 0}
              onAdd={() => {
                change(variant.id, 1);
              }}
              onRemove={() => {
                change(variant.id, -1);
              }}
            />
          );
        })
      )}
    </Screen>
  );
}
