import {
  type CatalogueStatus,
  PRODUCT_KIND_WORDS,
  type ProductRow,
} from "@omari/core";

import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { priceLine } from "../../lib/catalogue";
import { catalogue } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { Body, Button, Field, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/**
 * UI-SPEC 4.2 item 63: the business's products by name, found by part of a
 * name or a whole barcode, in use or archived. This is the catalogue on the
 * server, so it needs the network; the counter sells from what the phone
 * already holds.
 *
 * ponytail: the scan button and the category filter join with the scanner
 * and the phone's own catalogue (build plan 2.2, 2.4).
 */
export default function Products() {
  // Set when a scanned barcode is looking for the product it belongs on.
  const { barcode } = useLocalSearchParams<{ barcode?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<CatalogueStatus>("ACTIVE");
  const [more, setMore] = useState<ProductRow[]>([]);
  const [next, setNext] = useState<null | string>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const filter = { status, ...(search ? { search } : {}) };
  const made = useRemote(() => catalogue.recipes(id), id);
  const { data, problem, reload } = useRemote(async () => {
    setMore([]);
    setNext(undefined);
    return catalogue.products(id, filter);
  }, `${id}|${status}|${search}`);
  const rows = [...(data?.products ?? []), ...more];
  const after = next === undefined ? data?.next : next;

  const loadMore = () => {
    if (!after) return;
    setLoading(true);
    setFailure(undefined);
    catalogue
      .products(id, { ...filter, after })
      .then(
        (page) => {
          setMore((held) => [...held, ...page.products]);
          setNext(page.next);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setLoading(false);
      });
  };

  return (
    <Screen
      title={barcode ? "Choose the product" : "Products"}
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(barcode
        ? {}
        : {
            footer: (
              <>
                <Button
                  label="Add a product"
                  onPress={() => {
                    router.push("/manage/product-edit");
                  }}
                />
                <Button
                  label="Scan a barcode"
                  tone="secondary"
                  onPress={() => {
                    router.push("/manage/scan");
                  }}
                />
              </>
            ),
          })}
    >
      {barcode ? (
        <Body>{`Choose the product the barcode ${barcode} belongs on.`}</Body>
      ) : (made.data?.recipes.length ?? 0) > 0 ? (
        // Offered only once something is made to order: a shop that makes
        // nothing never sees recipes.
        <Row
          title="Recipes"
          detail="What each thing you make to order uses up"
          onPress={() => {
            router.push("/manage/recipes");
          }}
        />
      ) : null}
      <Field
        placeholder="Name or barcode"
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
      <Choice
        label="Show"
        options={[
          { label: "In use", value: "ACTIVE" },
          { label: "Archived", value: "ARCHIVED" },
        ]}
        value={status}
        onChange={setStatus}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your products" />
        )
      ) : rows.length === 0 ? (
        <Body muted>
          {search || status === "ARCHIVED"
            ? "No product matches."
            : "No products yet. Add the first thing you sell."}
        </Body>
      ) : (
        rows.map((row) => (
          <Row
            key={row.id}
            dot
            title={row.name}
            detail={[
              priceLine(row),
              row.variants > 1 ? `${String(row.variants)} variants` : null,
              row.kind === "STOCKED" ? null : PRODUCT_KIND_WORDS[row.kind],
            ]
              .filter(Boolean)
              .join(". ")}
            onPress={() => {
              router.push(
                barcode
                  ? `/manage/product-edit?id=${row.id}&barcode=${barcode}`
                  : `/manage/product?id=${row.id}`,
              );
            }}
          />
        ))
      )}
      {failure ? <LoadProblem text={failure} onRetry={loadMore} /> : null}
      {after ? (
        <Button
          label="More products"
          tone="secondary"
          busy={loading}
          onPress={loadMore}
        />
      ) : null}
    </Screen>
  );
}
