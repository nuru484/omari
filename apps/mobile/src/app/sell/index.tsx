import { Money, Quantity } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { scannedBarcode } from "../../lib/catalogue";
import {
  browseLocal,
  findBarcode,
  type LocalItem,
  recentItems,
  searchLocal,
} from "../../lib/catalogue-local";
import { addItem, changeLine, readCounter } from "../../lib/counter";
import { changeDraft, local, sync, useLocal } from "../../lib/runtime";
import { Banknote, Camera } from "../../ui/icons";
import {
  Banner,
  Button,
  Empty,
  Field,
  Loading,
  ProductRow,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { space } from "../../ui/theme";
import { toast } from "../../ui/toast";

function stockLine(item: LocalItem): { negative: boolean; text: string } {
  // A service, or something made to order, has no count to show.
  if (!item.counted) return { negative: false, text: "Not counted in stock" };
  const onHand = BigInt(item.onHand);
  if (onHand < 0n) return { negative: true, text: "Check this item" };
  if (onHand === 0n) return { negative: false, text: "None in stock" };
  return {
    negative: false,
    text: `${Quantity.format(Quantity.of(onHand))} ${item.baseUnit} in stock`,
  };
}

/**
 * UI-SPEC 4.3 item 88: the counter. Tap an item to add one; a repeat item
 * sells in three taps. What sold last is on top, anything else is a few
 * letters or a scan away, and all of it works with no network. The basket
 * is kept as it is built, so closing the app loses nothing.
 */
export default function Sell() {
  const counter = useLocal(readCounter);
  const [text, setText] = useState("");
  const [shelf, setShelf] = useState<{
    found: LocalItem[];
    recent: LocalItem[];
  } | null>(null);

  useEffect(() => {
    let current = true;
    void local(async (db) =>
      text.trim()
        ? { found: await searchLocal(db, text), recent: [] }
        : { found: await browseLocal(db), recent: await recentItems(db) },
    ).then((rows) => {
      if (current) setShelf(rows);
    });
    return () => {
      current = false;
    };
    // Read again when the basket or a sync changes what is held.
  }, [text, counter]);

  if (counter === null || shelf === null)
    return <Loading label="Opening the counter" />;
  const { draft, totals } = counter;
  const lines = draft.kind === "BASKET" ? draft.lines : [];

  const add = (item: LocalItem) =>
    void changeDraft((current) => addItem(current, item));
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
  const row = (item: LocalItem) => {
    const line = lines.find((held) => held.unitId === item.unitId);
    const stock = stockLine(item);
    return (
      <ProductRow
        key={item.unitId}
        name={item.name}
        price={`${Money.format(Money.fromWire(item.price))} a ${item.unit}`}
        stock={stock.text}
        stockTone={stock.negative ? "negative" : "normal"}
        count={line ? Number(line.count) / 1000 : 0}
        onAdd={() => {
          add(item);
        }}
        onRemove={() => {
          if (line)
            void changeDraft((current) =>
              changeLine(current, line.id, {
                count: (BigInt(line.count) - 1000n).toString(),
              }),
            );
        }}
      />
    );
  };
  const recent = new Set(shelf.recent.map((item) => item.unitId));
  const rest = shelf.found.filter((item) => !recent.has(item.unitId));

  return (
    <Screen
      title="Sell"
      {...(counter.seller ? { subtitle: counter.seller } : {})}
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
      right={
        <Button
          icon={Camera}
          label="Scan"
          tone="text"
          onPress={() => {
            router.push("/sell/scan");
          }}
        />
      }
      footer={
        <View style={{ gap: space.sm }}>
          <Button
            icon={Banknote}
            label={
              lines.length === 0
                ? "Charge"
                : `Charge ${Money.format(totals.total)}`
            }
            disabledReason={
              counter.stopped
                ? "Connect to the internet to keep selling."
                : lines.length === 0
                  ? "Tap an item to add it."
                  : undefined
            }
            onPress={() => {
              void changeDraft((current) => ({
                ...current,
                kind: "BASKET",
              })).then(() => {
                router.push("/sell/pay");
              });
            }}
          />
          {lines.length === 0 ? (
            <Button
              label="Quick sale: an amount with no items"
              tone="secondary"
              onPress={() => {
                router.push("/sell/quick");
              }}
            />
          ) : (
            <Button
              label={`Basket: ${String(lines.length)} ${lines.length === 1 ? "line" : "lines"}, discount, customer`}
              tone="secondary"
              onPress={() => {
                router.push("/sell/basket");
              }}
            />
          )}
        </View>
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
      {shelf.recent.length > 0 ? (
        <>
          <SectionTitle>Sold lately</SectionTitle>
          {shelf.recent.map(row)}
          {rest.length > 0 ? <SectionTitle>Everything</SectionTitle> : null}
        </>
      ) : null}
      {rest.map(row)}
      {shelf.found.length === 0 && shelf.recent.length === 0 ? (
        <Empty
          text={
            text.trim()
              ? "Nothing matches. Try fewer letters."
              : "No products on this phone yet. Pull down to sync when you are online."
          }
        />
      ) : null}
    </Screen>
  );
}
