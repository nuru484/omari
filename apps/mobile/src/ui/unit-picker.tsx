import { type ProductRow, unitExample } from "@omari/core";
import { useState } from "react";

import { priceLine } from "../lib/catalogue";
import { catalogue } from "../lib/runtime";
import { Banner, Body, Field, Loading, Row, Screen } from "./kit";
import { useRemote } from "./manage";

/** A way a counted product is sold, as picked: what a stock form needs of it. */
export interface PickedUnit {
  baseUnit: string;
  name: string;
  /** Whether the product keeps batches. */
  tracksBatches: boolean;
  unit: { factor: string; id: string; name: string };
  variantId: string;
}

/**
 * Finds a counted product by name or barcode, then one of the ways it is
 * sold: a carton as a carton. Shared by the forms that move stock.
 */
export function UnitPicker({
  businessId,
  onCancel,
  onPick,
  title,
}: {
  businessId: string;
  onCancel: () => void;
  onPick: (picked: PickedUnit) => void;
  title: string;
}) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<null | ProductRow>(null);
  const found = useRemote(
    () => catalogue.products(businessId, search ? { search } : {}),
    `${businessId}|${search}`,
  );
  const product = useRemote(
    async () =>
      chosen ? await catalogue.product(businessId, chosen.id) : null,
    `${businessId}|${chosen?.id ?? ""}`,
  );
  const rows = (found.data?.products ?? []).filter(
    (row) => row.kind === "STOCKED",
  );

  if (chosen)
    return (
      <Screen
        title="How is it packed?"
        subtitle={chosen.name}
        onBack={() => {
          setChosen(null);
        }}
      >
        {product.problem ? (
          <Banner tone="danger" text={product.problem} />
        ) : null}
        {product.data ? (
          product.data.variants.flatMap((variant) =>
            variant.units.map((unit) => (
              <Row
                key={unit.id}
                title={[variant.name, unit.name].filter(Boolean).join(", ")}
                detail={
                  unitExample(unit, variant.baseUnit) ?? `1 ${variant.baseUnit}`
                }
                onPress={() => {
                  onPick({
                    baseUnit: variant.baseUnit,
                    name: variant.name
                      ? `${chosen.name}, ${variant.name}`
                      : chosen.name,
                    tracksBatches: product.data?.tracksBatches ?? false,
                    unit: {
                      factor: unit.factor,
                      id: unit.id,
                      name: unit.name,
                    },
                    variantId: variant.id,
                  });
                }}
              />
            )),
          )
        ) : product.problem ? null : (
          <Loading label="Opening" />
        )}
      </Screen>
    );

  return (
    <Screen title={title} onBack={onCancel}>
      <Field
        label="Name or barcode"
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={() => {
          setSearch(typed.trim());
        }}
        returnKeyType="search"
        autoCorrect={false}
        maxLength={120}
      />
      {found.problem ? <Banner tone="danger" text={found.problem} /> : null}
      {found.data === null ? (
        found.problem ? null : (
          <Loading label="Finding your products" />
        )
      ) : rows.length === 0 ? (
        <Body muted>No counted product matches.</Body>
      ) : (
        rows.map((row) => (
          <Row
            key={row.id}
            title={row.name}
            detail={priceLine(row)}
            onPress={() => {
              setChosen(row);
            }}
          />
        ))
      )}
    </Screen>
  );
}
