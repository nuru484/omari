import { dotColour, Money } from "@omari/core";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useRef, useState } from "react";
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
import {
  addItem,
  changeLine,
  draftTotals,
  readCounter,
  type SaleDraft,
} from "../../lib/counter";
import { changeDraft, local, sync, useLocal, useSync } from "../../lib/runtime";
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
  const kept = useLocal(readCounter);
  const syncing = useSync().running;
  const categories = useLocal(localCategories);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Shelf>("all");
  const [items, setItems] = useState<LocalItem[] | null>(null);
  const { width } = useWindowDimensions();
  const across = width >= 900 ? 6 : width >= 600 ? 5 : 3;
  const tile = Math.floor((width - space.lg * 2 - GAP * (across - 1)) / across);

  /*
   * What a tap did, shown at once: the basket is saved behind it and read
   * back, and what is read takes over when nothing is still being saved.
   */
  const [mine, setMine] = useState<null | SaleDraft>(null);
  const saving = useRef(0);
  const keptDraft = useRef<null | SaleDraft>(null);
  useEffect(() => {
    keptDraft.current = kept?.draft ?? null;
    if (saving.current === 0) setMine(null);
  }, [kept]);
  const draft = mine ?? kept?.draft ?? null;
  const change = useCallback((next: (draft: SaleDraft) => SaleDraft) => {
    saving.current += 1;
    setMine((was) => {
      const from = was ?? keptDraft.current;
      return from && next(from);
    });
    void changeDraft(next).finally(() => {
      saving.current -= 1;
    });
  }, []);
  const add = useCallback(
    (item: LocalItem) => {
      change((current) => addItem(current, item));
    },
    [change],
  );
  const less = useCallback(
    (item: LocalItem) => {
      change((current) => {
        const line = current.lines.find((one) => one.unitId === item.unitId);
        return line
          ? changeLine(current, line.id, {
              count: (BigInt(line.count) - 1000n).toString(),
            })
          : current;
      });
    },
    [change],
  );
  // What is left changes with a sale made or a sync, not with each tap.
  const empty = (kept?.draft.lines.length ?? 0) === 0;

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
  }, [text, chosen, empty, syncing]);

  if (kept === null || draft === null || items === null)
    return <Loading kind="tiles" label="Opening the counter" />;
  const totals = mine ? draftTotals(mine, kept.tax) : kept.totals;
  const lines = draft.kind === "BASKET" ? draft.lines : [];
  const held = new Map(
    lines.map((line) => [line.unitId, Number(line.count) / 1000]),
  );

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
      onRefresh={sync}
      footer={
        lines.length === 0 ? (
          <Button
            label="Quick sale"
            tone="secondary"
            {...(kept.stopped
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
              {...(kept.stopped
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
      {kept.stopped ? (
        <Banner
          tone="warning"
          text="Offline too long. Connect to the internet to keep selling."
        />
      ) : null}
      <Field
        hideLabel
        label="Find an item"
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        placeholder="Name or barcode"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        maxLength={60}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan a barcode"
            onPress={() => {
              router.push("/sell/scan");
            }}
            style={s.scan}
          >
            <ScanBarcode size={24} color={color.link} />
          </Pressable>
        }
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
              ? "Nothing matches."
              : chosen === "recent"
                ? "Nothing sold yet."
                : "No products yet. Pull down to sync."
          }
        />
      ) : (
        <View style={s.grid}>
          {items.map((item) => (
            <Sellable
              key={item.unitId}
              item={item}
              width={tile}
              count={held.get(item.unitId) ?? 0}
              add={add}
              less={less}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

/** One item on the counter. Kept as drawn until its own count changes, so a tap redraws one tile. */
const Sellable = memo(function Sellable({
  add,
  count,
  item,
  less,
  width,
}: {
  add: (item: LocalItem) => void;
  count: number;
  item: LocalItem;
  less: (item: LocalItem) => void;
  width: number;
}) {
  return (
    <ProductTile
      width={width}
      hue={item.category ?? item.name}
      name={item.factor === "1000" ? item.name : `${item.name}, ${item.unit}`}
      price={Money.format(Money.fromWire(item.price))}
      warn={item.counted === 1 && BigInt(item.onHand) < 0n}
      count={count}
      onAdd={() => {
        add(item);
      }}
      onRemove={() => {
        less(item);
      }}
    />
  );
});

const s = StyleSheet.create({
  scan: {
    flex: 1,
    width: touch,
    alignItems: "center",
    justifyContent: "center",
  },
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
