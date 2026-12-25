import { can, type StockRow } from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice } from "../../lib/runtime";
import { stockLine } from "../../lib/stock";
import { Choice } from "../../ui/apply";
import { Body, Button, Field, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const title = (row: StockRow) =>
  row.variant ? `${row.product}, ${row.variant}` : row.product;

/**
 * UI-SPEC 4.2 items 70 and 75: what this phone's branch holds, found by
 * name or barcode, with a list of only what is low. It reads the server's
 * count, so it needs the network.
 */
export default function Stock() {
  const { low: startLow } = useLocalSearchParams<{ low?: string }>();
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<"all" | "low">(startLow ? "low" : "all");
  const [more, setMore] = useState<StockRow[]>([]);
  const [next, setNext] = useState<null | string>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const filter = {
    branchId,
    ...(show === "low" ? { low: "1" as const } : {}),
    ...(search ? { search } : {}),
  };
  const { data, problem, reload } = useRemote(async () => {
    setMore([]);
    setNext(undefined);
    return stock.list(id, filter);
  }, `${id}|${branchId}|${show}|${search}`);
  // Coming back from receiving or adjusting shows the new count.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const rows = [...(data?.stock ?? []), ...more];
  const after = next === undefined ? data?.next : next;
  const receives =
    business !== null &&
    can(business.role, "stock.receive") &&
    business.status === "APPROVED";

  const loadMore = () => {
    if (!after) return;
    setLoading(true);
    setFailure(undefined);
    stock
      .list(id, { ...filter, after })
      .then(
        (page) => {
          setMore((held) => [...held, ...page.stock]);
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
      title="Stock"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(receives
        ? {
            footer: (
              <Button
                label="Receive stock"
                onPress={() => {
                  router.push("/manage/receive");
                }}
              />
            ),
          }
        : {})}
    >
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
      <Row
        title="Transfers"
        detail="Stock sent to and from other branches"
        onPress={() => {
          router.push("/manage/stock-transfers");
        }}
      />
      <Row
        title="Stocktakes"
        detail="Count the shelf against the book"
        onPress={() => {
          router.push("/manage/stocktakes");
        }}
      />
      <Row
        title="Expiry"
        detail="What is past its date, or close to it"
        onPress={() => {
          router.push("/manage/expiry");
        }}
      />
      <Choice
        label="Show"
        options={[
          { label: "Everything", value: "all" },
          { label: "Low stock", value: "low" },
        ]}
        value={show}
        onChange={setShow}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Counting your stock" />
        )
      ) : rows.length === 0 ? (
        <Body muted>
          {show === "low"
            ? "Nothing is low at this branch."
            : search
              ? "Nothing matches."
              : "Nothing is counted in stock yet. Add products first."}
        </Body>
      ) : (
        rows.map((row) => (
          <Row
            key={row.variantId}
            dot
            title={row.low ? `${title(row)} (low)` : title(row)}
            detail={stockLine(row)}
            onPress={() => {
              router.push(
                `/manage/stock-item?id=${row.variantId}&name=${encodeURIComponent(title(row))}`,
              );
            }}
          />
        ))
      )}
      {failure ? <LoadProblem text={failure} onRetry={loadMore} /> : null}
      {after ? (
        <Button
          label="More items"
          tone="secondary"
          busy={loading}
          onPress={loadMore}
        />
      ) : null}
    </Screen>
  );
}
