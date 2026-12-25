import { dotColour, Money } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";

import { scannedBarcode } from "../../lib/catalogue";
import {
  browseLocal,
  findBarcode,
  localCategories,
  type LocalItem,
  recentItems,
  searchLocal,
} from "../../lib/catalogue-local";
import { addItem, changeLine, readCounter } from "../../lib/counter";
import { changeDraft, local, sync, useLocal } from "../../lib/runtime";
import { ScanBarcode } from "../../ui/icons";
import {
  Banner,
  Button,
  Empty,
  Field,
  Loading,
  ProductTile,
  Screen,
} from "../../ui/kit";
import { Text } from "../../ui/text";
import { color, space, touch } from "../../ui/theme";
import { toast } from "../../ui/toast";

const GAP = 8;
/** What sold last, then everything, then the shop's own categories. */
type Shelf = "all" | "recent" | (string & {});

/**
 * UI-SPEC 4.3 item 88: the counter, after a tablet till. Each item is a
 * coloured square: tap it to add one. What sold last is a tab, each category
 * is another, and anything else is a few letters or a scan away; all of it
 * works with no network. The basket is kept as it is built, so closing the
 * app loses nothing.
 */
export default function Sell() {
  const counter = useLocal(readCounter);
  const categories = useLocal(localCategories);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Shelf>("all");
  const [items, setItems] = useState<LocalItem[] | null>(null);
  const { width } = useWindowDimensions();
  const across = width >= 900 ? 6 : width >= 600 ? 5 : 3;
  const tile = Math.floor((width - space.lg * 2 - GAP * (across - 1)) / across);

  useEffect(() => {
    let current = true;
    void local((db) =>
      text.trim()
        ? searchLocal(db, text)
        : chosen === "recent"
          ? recentItems(db, 30)
          : browseLocal(db, chosen === "all" ? undefined : chosen),
    ).then((rows) => {
      if (current) setItems(rows);
    });
    return () => {
      current = false;
    };
    // Read again when the basket or a sync changes what is held.
  }, [text, chosen, counter]);

  if (counter === null || items === null)
    return <Loading label="Opening the counter" />;
  const { draft, totals } = counter;
  const lines = draft.kind === "BASKET" ? draft.lines : [];
  const held = (item: LocalItem) =>
    lines.find((line) => line.unitId === item.unitId);

  const add = (item: LocalItem) =>
    void changeDraft((current) => addItem(current, item));
  const less = (item: LocalItem) => {
    const line = held(item);
    if (line)
      void changeDraft((current) =>
        changeLine(current, line.id, {
          count: (BigInt(line.count) - 1000n).toString(),
        }),
      );
  };
  /** A scanner that types, or a code typed by hand: Enter adds its item. */
  const submit = () => {
    const barcode = scannedBarcode(text);
    if (!barcode) return;
    void local((db) => findBarcode(db, barcode)).then((item) => {
      if (!item) {
        toast("No item has that barcode.", "error");
        return;
      }
      add(item);
      setText("");
    });
  };
  const shelves: { id: Shelf; name: string; tint?: string }[] = [
    { id: "all", name: "All items" },
    { id: "recent", name: "Sold lately" },
    ...(categories ?? []).map(({ id, name }) => ({
      id,
      name,
      tint: dotColour(name),
    })),
  ];

  return (
    <Screen
      title="Sell"
      {...(counter.seller ? { subtitle: counter.seller } : {})}
      onRefresh={sync}
      right={
        <Button
          icon={ScanBarcode}
          label="Scan"
          tone="text"
          onPress={() => {
            router.push("/sell/scan");
          }}
        />
      }
      footer={
        lines.length === 0 ? (
          <Button
            label="Quick sale, no items"
            tone="secondary"
            {...(counter.stopped
              ? { disabledReason: "Connect to the internet to keep selling." }
              : {})}
            onPress={() => {
              router.push("/sell/quick");
            }}
          />
        ) : (
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button
              style={{ flex: 2 }}
              label={`Basket (${String(lines.length)})`}
              tone="secondary"
              onPress={() => {
                router.push("/sell/basket");
              }}
            />
            <Button
              style={{ flex: 3 }}
              label={`Charge ${Money.format(totals.total)}`}
              {...(counter.stopped
                ? { disabledReason: "Connect to the internet to keep selling." }
                : {})}
              onPress={() => {
                void changeDraft((current) => ({
                  ...current,
                  kind: "BASKET",
                })).then(() => {
                  router.push("/sell/pay");
                });
              }}
            />
          </View>
        )
      }
    >
      {counter.stopped ? (
        <Banner
          tone="warning"
          text="This phone has been offline too long, so selling has stopped. Connect to the internet and pull down to sync. Everything on this phone is kept."
        />
      ) : null}
      <Field
        label="Find an item"
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        placeholder="Name or barcode"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={60}
      />
      {text.trim() ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.shelves}
          contentContainerStyle={s.shelvesIn}
          accessibilityRole="tablist"
        >
          {shelves.map((shelf) => {
            const on = shelf.id === chosen;
            return (
              <Pressable
                key={shelf.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setChosen(shelf.id);
                }}
                style={[s.shelf, on && s.shelfOn]}
              >
                {shelf.tint ? (
                  <View style={[s.swatch, { backgroundColor: shelf.tint }]} />
                ) : null}
                <Text
                  style={[s.shelfText, on && s.shelfTextOn]}
                  numberOfLines={1}
                >
                  {shelf.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {items.length === 0 ? (
        <Empty
          text={
            text.trim()
              ? "Nothing matches. Try fewer letters."
              : chosen === "recent"
                ? "What you sell shows here, the latest first."
                : "No products on this phone yet. Pull down to sync when you are online."
          }
        />
      ) : (
        <View style={s.grid}>
          {items.map((item) => (
            <ProductTile
              key={item.unitId}
              width={tile}
              hue={item.category ?? item.name}
              name={
                item.factor === "1000"
                  ? item.name
                  : `${item.name}, ${item.unit}`
              }
              price={Money.format(Money.fromWire(item.price))}
              warn={item.counted === 1 && BigInt(item.onHand) < 0n}
              count={Number(held(item)?.count ?? 0) / 1000}
              onAdd={() => {
                add(item);
              }}
              onRemove={() => {
                less(item);
              }}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  shelves: { marginHorizontal: -space.lg, backgroundColor: color.surface },
  shelvesIn: { paddingHorizontal: space.sm },
  shelf: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    borderBottomWidth: 3,
    borderColor: "transparent",
  },
  shelfOn: { borderColor: color.primary },
  shelfText: { fontSize: 15, fontWeight: "600", color: color.muted },
  shelfTextOn: { color: color.text },
  swatch: { width: 14, height: 14, borderRadius: 3 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
});
