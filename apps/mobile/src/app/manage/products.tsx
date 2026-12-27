import {
  type CatalogueStatus,
  PRODUCT_KIND_WORDS,
  type ProductRow,
} from "@omari/core";

import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";

import { failureText } from "../../lib/auth-form";
import { priceLine } from "../../lib/catalogue";
import { catalogue } from "../../lib/runtime";
import { ListChecks, ScanBarcode } from "../../ui/icons";
import {
  Body,
  Button,
  Field,
  Loading,
  Row,
  Screen,
  Group,
  Pills,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { Text } from "../../ui/text";
import { color, font, touch } from "../../ui/theme";

/**
 * UI-SPEC 4.2 item 63: the business's products by name, found by part of a
 * name or a whole barcode, in use or archived. This is the catalogue on the
 * server, so it needs the network; the counter sells from what the phone
 * already holds.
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
  const made = useRemote(() => catalogue.recipes(id), id, { keep: "recipes" });
  const { data, problem, reload } = useRemote(
    async () => {
      setMore([]);
      setNext(undefined);
      return catalogue.products(id, filter);
    },
    `${id}|${status}|${search}`,
    { keep: "products" },
  );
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
              <Button
                label="Add a product"
                onPress={() => {
                  router.push("/manage/product-edit");
                }}
              />
            ),
            // Offered only once something is made to order: a shop that
            // makes nothing never sees recipes.
            right:
              (made.data?.recipes.length ?? 0) > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={12}
                  onPress={() => {
                    router.push("/manage/recipes");
                  }}
                >
                  <Text style={s.link}>Recipes</Text>
                </Pressable>
              ) : undefined,
          })}
    >
      {barcode ? (
        <Body>{`Choose the product the barcode ${barcode} belongs on.`}</Body>
      ) : null}
      <Field
        placeholder="Name or barcode"
        label="Name or barcode"
        hideLabel
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={() => {
          setSearch(typed.trim());
        }}
        returnKeyType="search"
        right={
          barcode ? undefined : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Scan a barcode"
              onPress={() => {
                router.push("/manage/scan");
              }}
              style={s.scan}
            >
              <ScanBarcode size={22} color={color.text} />
            </Pressable>
          )
        }
        autoCorrect={false}
        maxLength={120}
      />
      <Pills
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
      {barcode || status === "ARCHIVED" || search ? null : (
        <Group>
          <Row
            icon={ListChecks}
            tint={color.link}
            title="Choose from our list"
            onPress={() => {
              router.push("/manage/starter-products");
            }}
          />
        </Group>
      )}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your products" />
        )
      ) : rows.length === 0 ? (
        <Body muted>
          {search || status === "ARCHIVED"
            ? "No product matches."
            : "No products yet. Choose from our list to start, or add your own."}
        </Body>
      ) : (
        <Group>
          {rows.map((row) => (
            <Row
              key={row.id}
              dot
              picture={row.imageUrl}
              title={row.name}
              {...(row.kind === "STOCKED"
                ? {}
                : { detail: PRODUCT_KIND_WORDS[row.kind] })}
              end={priceLine(row)}
              {...(row.variants > 1
                ? { endNote: `${String(row.variants)} variants` }
                : {})}
              onPress={() => {
                router.push(
                  barcode
                    ? `/manage/product-edit?id=${row.id}&barcode=${barcode}`
                    : `/manage/product?id=${row.id}`,
                );
              }}
            />
          ))}
        </Group>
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

const s = StyleSheet.create({
  link: { fontSize: font.small, fontWeight: "500", color: color.link },
  scan: {
    flex: 1,
    width: touch,
    alignItems: "center",
    justifyContent: "center",
  },
});
