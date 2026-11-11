import { can, stocktakeWord } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { formatDate } from "../../lib/format";
import { stock, useDevice } from "../../lib/runtime";
import { Body, Button, Empty, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/**
 * UI-SPEC 4.6 item 177: this branch's stock counts, newest first, with
 * where each stands. One is open at a branch at a time: starting a count
 * is offered when none is.
 */
export default function Stocktakes() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const { data, problem, reload } = useRemote(
    () => stock.stocktakes(id, { branchId }),
    `${id}|${branchId}`,
  );
  // Coming back from counting or posting shows where it now stands.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const open = data?.stocktakes.some(
    (row) => row.status === "COUNTING" || row.status === "IN_REVIEW",
  );
  const starts =
    business !== null &&
    can(business.role, "stock.count") &&
    business.status === "APPROVED" &&
    data !== null &&
    !open;

  return (
    <Screen
      title="Stocktakes"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(starts
        ? {
            footer: (
              <Button
                label="Start a count"
                onPress={() => {
                  router.push("/manage/stocktake-new");
                }}
              />
            ),
          }
        : {})}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Finding stocktakes" />
      ) : data.stocktakes.length === 0 ? (
        <Empty text="No stock has been counted at this branch yet. A count sets what is on the shelf against what the book says." />
      ) : (
        <>
          {data.stocktakes.map((row) => (
            <Row
              key={row.id}
              title={`${row.number}, ${stocktakeWord(row.status).toLowerCase()}`}
              detail={`${row.whole ? "The whole branch" : "Some categories"}. ${String(row.counted)} ${row.counted === 1 ? "count" : "counts"}. Started ${formatDate(new Date(row.startedAt))}`}
              onPress={() => {
                router.push(`/manage/stocktake?id=${row.id}`);
              }}
            />
          ))}
          {data.next ? (
            <Body muted>
              The latest 50. Older ones are in Omari on the web.
            </Body>
          ) : null}
        </>
      )}
    </Screen>
  );
}
