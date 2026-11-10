import { can, Cost, type MovementType, Quantity } from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";

import { formatDate } from "../../lib/format";
import { stock, useDevice } from "../../lib/runtime";
import { batchLine, stockLine } from "../../lib/stock";
import {
  Banner,
  Body,
  Button,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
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
  const adjusts =
    business !== null &&
    can(business.role, "stock.adjust") &&
    business.status === "APPROVED";
  const row = data?.row;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Screen
      title={name}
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
          <Loading label="Opening" />
        )
      ) : (
        <>
          {row ? (
            <>
              {row.low ? (
                <Banner tone="warning" text="This is low at this branch." />
              ) : null}
              <Body>{stockLine(row)}</Body>
              {row.averageCost ? (
                <Body muted>
                  {`${Cost.format(Cost.fromWire(row.averageCost))} each on average.`}
                </Body>
              ) : null}
            </>
          ) : (
            <Body muted>Nothing on hand at this branch.</Body>
          )}
          {/* UI-SPEC 4.6 item 165: by last day, for a product that keeps batches. */}
          {data.batches.length > 0 ? (
            <>
              <SectionTitle>Batches</SectionTitle>
              {data.batches.map((batch) => (
                <Body key={batch.id}>
                  {`Batch ${batch.number}: ${batchLine(batch, today)}`}
                </Body>
              ))}
            </>
          ) : null}
          <SectionTitle>What happened to it</SectionTitle>
          {data.movements.length === 0 ? (
            <Body muted>No stock has moved yet.</Body>
          ) : (
            data.movements.map((move) => (
              <Body key={move.id}>
                {`${move.quantity.startsWith("-") ? "" : "+"}${Quantity.format(Quantity.fromWire(move.quantity))}  ${WORDS[move.type]}, ${formatDate(new Date(move.occurredAt))}`}
              </Body>
            ))
          )}
        </>
      )}
    </Screen>
  );
}
