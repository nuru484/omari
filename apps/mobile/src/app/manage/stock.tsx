import { can, Quantity, type StockRow } from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice, useStockTools } from "../../lib/runtime";
import { CalendarDays, ClipboardCheck, Truck } from "../../ui/icons";
import {
  Button,
  Empty,
  Field,
  Loading,
  Pills,
  Row,
  Screen,
  Tile,
  Group,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { space } from "../../ui/theme";

const title = (row: StockRow) =>
  row.variant ? `${row.product}, ${row.variant}` : row.product;

const left = (row: StockRow) =>
  `${Quantity.format(Quantity.fromWire(row.onHand))} ${row.baseUnit === "piece" ? "" : `${row.baseUnit} `}left`;

/**
 * UI-SPEC 4.2 items 70 and 75: what this phone's branch holds, found by
 * name or barcode, with a list of only what is low. It reads the server's
 * count, so it needs the network. Receiving, counting and moving stock are
 * there only where the owner has turned them on from the web.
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
  const tools = useStockTools();
  const receives =
    tools &&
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
        hideLabel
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
      <Pills
        value={show}
        onChange={setShow}
        options={[
          { label: "Everything", value: "all" },
          { label: "Running low", value: "low" },
        ]}
      />
      {tools ? (
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Tile
            icon={Truck}
            label="Transfers"
            onPress={() => {
              router.push("/manage/stock-transfers");
            }}
          />
          <Tile
            icon={ClipboardCheck}
            label="Stocktakes"
            onPress={() => {
              router.push("/manage/stocktakes");
            }}
          />
          <Tile
            icon={CalendarDays}
            label="Expiry"
            onPress={() => {
              router.push("/manage/expiry");
            }}
          />
        </View>
      ) : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Counting your stock" />
        )
      ) : rows.length === 0 ? (
        <Empty
          text={
            show === "low"
              ? "Nothing is running low."
              : search
                ? "Nothing matches."
                : "No stock yet."
          }
        />
      ) : (
        <Group>
          {rows.map((row) => (
            <Row
              key={row.variantId}
              dot
              title={title(row)}
              end={left(row)}
              {...(row.onHand.startsWith("-")
                ? { endNote: "Count it", endTone: "bad" }
                : row.low
                  ? { endNote: "Running low", endTone: "wait" }
                  : {})}
              onPress={() => {
                router.push(
                  `/manage/stock-item?id=${row.variantId}&name=${encodeURIComponent(title(row))}`,
                );
              }}
            />
          ))}
        </Group>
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
