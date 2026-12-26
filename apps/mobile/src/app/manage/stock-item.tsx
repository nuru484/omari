import { batchWord, can, Cost, type MovementType, Quantity } from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";

import { formatDate } from "../../lib/format";
import { stock, useDevice, useStockTools } from "../../lib/runtime";
import { Facts, Head, Heading } from "../../ui/detail";
import { Boxes } from "../../ui/icons";
import { Button, Empty, Group, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const WORDS: Record<MovementType, string> = {
  ADJUSTMENT: "Adjusted",
  EXPIRY_WRITE_OFF: "Expired, written off",
  OPENING: "Opening stock",
  RECEIPT: "Received",
  RECIPE_CONSUMPTION: "Used in a recipe",
  RETURN: "Returned",
  SALE: "Sold",
  STOCKTAKE: "Stocktake",
  TRANSFER_IN: "Transferred in",
  TRANSFER_OUT: "Transferred out",
};

/**
 * UI-SPEC 4.2 item 71: one item at this phone's branch: what is on hand,
 * its cost for those who may see it, and every movement with what caused
 * it. Stock held for sales joins it with reservations (build plan 3.2).
 */
export default function StockItem() {
  const { id: variantId = "", name = "Item" } = useLocalSearchParams<{
    id?: string;
    name?: string;
  }>();
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const { data, problem, reload } = useRemote(async () => {
    const [list, ledger, held] = await Promise.all([
      stock.list(id, { branchId, search: name }),
      stock.movements(id, { branchId, variantId }),
      stock.batches(id, { branchId, variantId }),
    ]);
    return {
      batches: held.batches,
      movements: ledger.movements,
      row: list.stock.find((row) => row.variantId === variantId) ?? null,
    };
  }, `${id}|${branchId}|${variantId}`);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const tools = useStockTools();
  const adjusts =
    tools &&
    business !== null &&
    can(business.role, "stock.adjust") &&
    business.status === "APPROVED";
  const row = data?.row;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Screen
      quiet
      ground="grey"
      title="Stock"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(adjusts && row
        ? {
            footer: (
              <Button
                label="Adjust stock"
                onPress={() => {
                  router.push(
                    `/manage/adjust?id=${variantId}&name=${encodeURIComponent(name)}&unit=${encodeURIComponent(row.baseUnit)}&onHand=${row.onHand}&reorderAt=${row.reorderAt ?? ""}`,
                  );
                }}
              />
            ),
          }
        : {})}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading kind="detail" label="Opening" />
        )
      ) : (
        <>
          <Head
            icon={Boxes}
            title={`${row ? Quantity.format(Quantity.fromWire(row.onHand)) : "0"} ${row?.baseUnit ?? ""} left`}
            subtitle={name}
            badge={
              row?.onHand.startsWith("-")
                ? { text: "Count it: the book is below nothing", tone: "bad" }
                : row?.low
                  ? { text: "Running low", tone: "wait" }
                  : undefined
            }
          />
          {row ? (
            <Facts
              rows={[
                [
                  "Warn me at",
                  row.reorderAt
                    ? `${Quantity.format(Quantity.fromWire(row.reorderAt))} ${row.baseUnit}`
                    : null,
                ],
                [
                  "Cost of each, on average",
                  row.averageCost
                    ? Cost.format(Cost.fromWire(row.averageCost))
                    : null,
                ],
              ]}
            />
          ) : null}
          {/* UI-SPEC 4.6 item 165: by last day, for a product that keeps batches. */}
          {data.batches.length > 0 ? (
            <>
              <Heading>Batches</Heading>
              <Group>
                {data.batches.map((batch) => (
                  <Row
                    key={batch.id}
                    title={`Batch ${batch.number}`}
                    detail={batchWord(batch.expiresOn, today)}
                    end={`${Quantity.format(Quantity.fromWire(batch.onHand))} left`}
                  />
                ))}
              </Group>
            </>
          ) : null}
          <Heading>History</Heading>
          {data.movements.length === 0 ? (
            <Empty text="No stock has moved yet." />
          ) : (
            <Group>
              {data.movements.map((move) => {
                const out = move.quantity.startsWith("-");
                return (
                  <Row
                    key={move.id}
                    title={WORDS[move.type]}
                    detail={formatDate(new Date(move.occurredAt))}
                    end={`${out ? "" : "+"}${Quantity.format(Quantity.fromWire(move.quantity))}`}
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
