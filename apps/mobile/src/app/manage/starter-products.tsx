import {
  STARTER_PRODUCTS,
  starterCategories,
  type StarterChosen,
  starterFresh,
  starterPrice,
  type StarterProduct,
  starterReady,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { catalogue, sync } from "../../lib/runtime";
import { Check } from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Field,
  Group,
  Loading,
  Row,
  Screen,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";
import { toast } from "../../ui/toast";

/** Matches drawn at once: past this, a longer word finds it sooner. */
const MOST = 40;

function Item({
  chosen,
  onChange,
  onTick,
  product,
  taken,
}: {
  chosen: StarterChosen | undefined;
  onChange: (next: StarterChosen) => void;
  onTick: () => void;
  product: StarterProduct;
  taken: boolean;
}) {
  const { baseUnit, kind, name, pack } = product;
  const on = taken || chosen !== undefined;
  const wrong = (text: string) =>
    text.trim() !== "" && !starterPrice(text)
      ? "Enter an amount, such as 4.50"
      : undefined;
  return (
    <View style={s.item}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: taken }}
        disabled={taken}
        onPress={onTick}
        style={({ pressed }) => [s.line, pressed && { opacity: 0.6 }]}
      >
        <View style={[s.box, on && s.boxOn, taken && { opacity: 0.4 }]}>
          {on ? <Check size={15} color={color.onPrimary} /> : null}
        </View>
        <View style={s.words}>
          <Text style={s.name}>{name}</Text>
          <Text style={s.help}>
            {taken
              ? "Already in your products"
              : `Sold by the ${baseUnit}${pack ? `, or a ${pack.name} of ${String(pack.holds)}` : ""}`}
          </Text>
        </View>
      </Pressable>
      {chosen && !taken ? (
        <View style={s.prices}>
          <Field
            label={`Price a ${baseUnit}, in cedis`}
            placeholder="0.00"
            keyboardType="decimal-pad"
            maxLength={12}
            value={chosen.price}
            error={wrong(chosen.price)}
            onChangeText={(price) => {
              onChange({ ...chosen, price });
            }}
          />
          {pack ? (
            <Field
              label={`Price a ${pack.name}, if you sell it whole`}
              placeholder="0.00"
              keyboardType="decimal-pad"
              maxLength={12}
              value={chosen.packPrice}
              error={wrong(chosen.packPrice)}
              onChangeText={(packPrice) => {
                onChange({ ...chosen, packPrice });
              }}
            />
          ) : null}
          {kind === "STOCKED" ? (
            <View style={s.dates}>
              <Text style={s.name}>Keep expiry dates</Text>
              <Switch
                accessibilityLabel={`Keep expiry dates for ${name}`}
                value={chosen.tracksBatches}
                trackColor={{ true: color.primary }}
                thumbColor={color.surface}
                onValueChange={(tracksBatches) => {
                  onChange({ ...chosen, tracksBatches });
                }}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Omari's own list of what shops sell (design 7.4): a category, ticks, and
 * the shop's own prices. The categories of its trade come first.
 */
export default function StarterProducts() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [category, setCategory] = useState<string>();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<ReadonlyMap<string, StarterChosen>>(
    new Map(),
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { data, problem, reload } = useRemote(() => catalogue.starter(id), id);

  const taken = new Set(data?.taken);
  const ready = starterReady(chosen);
  const unpriced = chosen.size - ready.length;
  const typed = search.trim().toLowerCase();
  const matches = STARTER_PRODUCTS.filter((product) =>
    typed
      ? product.name.toLowerCase().includes(typed)
      : product.category === category,
  );
  const edit = (change: (next: Map<string, StarterChosen>) => void) => {
    const next = new Map(chosen);
    change(next);
    setChosen(next);
  };
  const save = () => {
    setBusy(true);
    setFailure(undefined);
    catalogue
      .addStarter(id, ready.slice(0, 300))
      .then(
        ({ added }) => {
          toast(
            `${String(added)} ${added === 1 ? "product" : "products"} added`,
          );
          // The counter sells them as soon as they have come down.
          void sync();
          router.back();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title={category && !typed ? category : "Choose from our list"}
      onBack={() => {
        if (category || typed) {
          setCategory(undefined);
          setSearch("");
        } else router.back();
      }}
      {...(chosen.size > 0
        ? {
            footer: (
              <Button
                label={
                  ready.length === 0
                    ? "Add products"
                    : `Add ${String(ready.length)} ${ready.length === 1 ? "product" : "products"}`
                }
                busy={busy}
                disabledReason={
                  unpriced > 0
                    ? `${String(unpriced)} still ${unpriced === 1 ? "needs" : "need"} a price`
                    : undefined
                }
                onPress={save}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Opening the list" />
        )
      ) : (
        <>
          <Field
            hideLabel
            label="Find a product"
            placeholder="Find a product, such as Milo"
            autoCorrect={false}
            value={search}
            onChangeText={setSearch}
          />
          {category || typed ? (
            matches.length === 0 ? (
              <Body muted>
                Nothing on the list has that name. You can add it yourself.
              </Body>
            ) : (
              <>
                {matches.slice(0, MOST).map((product) => (
                  <Item
                    key={product.name}
                    product={product}
                    chosen={chosen.get(product.name)}
                    taken={taken.has(product.name)}
                    onTick={() => {
                      edit((next) => {
                        if (!next.delete(product.name))
                          next.set(product.name, starterFresh(product));
                      });
                    }}
                    onChange={(now) => {
                      edit((next) => next.set(product.name, now));
                    }}
                  />
                ))}
                {matches.length > MOST ? (
                  <Body muted>Type more of the name to see the rest.</Body>
                ) : null}
              </>
            )
          ) : (
            <Group>
              {starterCategories(data.category).map((name) => {
                const n = STARTER_PRODUCTS.filter(
                  (product) =>
                    product.category === name && chosen.has(product.name),
                ).length;
                return (
                  <Row
                    key={name}
                    title={name}
                    {...(n > 0 ? { end: `${String(n)} chosen` } : {})}
                    onPress={() => {
                      setCategory(name);
                    }}
                  />
                );
              })}
            </Group>
          )}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  item: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    paddingVertical: space.md,
    gap: space.md,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 44 },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: color.line,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: color.primary, borderColor: color.primary },
  words: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: font.body, color: color.text },
  help: { fontSize: font.small, color: color.muted },
  prices: { paddingLeft: 38, gap: space.md },
  dates: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
});
