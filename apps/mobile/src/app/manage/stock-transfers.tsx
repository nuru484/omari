import { can, type TransferStatus } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { formatDate } from "../../lib/format";
import { stock, useDevice } from "../../lib/runtime";
import { transferLine, transferTitle } from "../../lib/stock";
import { Choice } from "../../ui/apply";
import { Body, Button, Empty, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/**
 * UI-SPEC 4.6 item 171: stock sent to and from this phone's branch, newest
 * first, with where each stands. Stock on its way is in neither branch's
 * count until the branch it is going to confirms it.
 */
export default function Transfers() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const [show, setShow] = useState<"" | TransferStatus>("SENT");
  const { data, problem, reload } = useRemote(
    () => stock.transfers(id, { branchId, ...(show ? { status: show } : {}) }),
    `${id}|${branchId}|${show}`,
  );
  // Coming back from sending or confirming one shows it as it now stands.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const sends =
    business !== null &&
    can(business.role, "transfer.create") &&
    business.status === "APPROVED";

  return (
    <Screen
      title="Transfers"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(sends
        ? {
            footer: (
              <Button
                label="Send stock to another branch"
                onPress={() => {
                  router.push("/manage/stock-transfer-new");
                }}
              />
            ),
          }
        : {})}
    >
      <Choice
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { label: "On its way", value: "SENT" },
          { label: "Every transfer", value: "" },
        ]}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Finding transfers" />
      ) : data.transfers.length === 0 ? (
        <Empty
          text={
            show === "SENT"
              ? "Nothing is on its way to or from this branch."
              : "No transfers at this branch yet."
          }
        />
      ) : (
        <>
          {data.transfers.map((row) => (
            <Row
              key={row.id}
              title={transferTitle(row)}
              detail={`${transferLine(row)}. Sent ${formatDate(new Date(row.sentAt))}`}
              onPress={() => {
                router.push(`/manage/stock-transfer?id=${row.id}`);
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
