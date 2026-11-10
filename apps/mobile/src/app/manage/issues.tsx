import { issueWords, type PaymentIssueView, resolutionWord } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { formatDate } from "../../lib/format";
import { issueAbout } from "../../lib/payouts";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { Body, Empty, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const standing = (issue: PaymentIssueView) =>
  issue.status === "RESOLVED"
    ? resolutionWord(issue.resolution ?? "")
    : issue.owner === "MERCHANT"
      ? "You decide"
      : "Omari is checking";

/**
 * UI-SPEC 4.4 item 130: mobile money payments that need a person to look
 * at them. Omari sees to most; a payment that came late is the business's
 * to decide.
 */
export default function PaymentIssues() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [status, setStatus] = useState<"OPEN" | "RESOLVED">("OPEN");
  const { data, problem, reload } = useRemote(
    () => manage.issues(id, status),
    `${id}|${status}`,
  );
  // Coming back from deciding one shows it gone from the open list.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payment issues" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (data === null) return <Loading label="Opening payment issues" />;

  return (
    <Screen title="Payment issues" onBack={back} onRefresh={reload}>
      <Choice
        label="Show"
        value={status}
        onChange={setStatus}
        options={[
          { label: "Open", value: "OPEN" },
          { label: "Closed", value: "RESOLVED" },
        ]}
      />
      {data.issues.length === 0 ? (
        <Empty
          text={
            status === "OPEN"
              ? "Nothing needs looking at. Every mobile money payment ended as it should."
              : "No closed issues yet."
          }
        />
      ) : (
        data.issues.map((issue) => (
          <Row
            key={issue.id}
            title={issueWords(issue.kind).title}
            detail={[
              issueAbout(issue),
              standing(issue),
              formatDate(new Date(issue.createdAt)),
            ]
              .filter(Boolean)
              .join(". ")}
            onPress={() => {
              router.push(`/manage/issue?id=${issue.id}`);
            }}
          />
        ))
      )}
      {data.next ? (
        <Body muted>The first 50. The rest are in Omari on the web.</Body>
      ) : null}
    </Screen>
  );
}
