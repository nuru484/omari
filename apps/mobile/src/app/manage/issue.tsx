import { can, issueWords, type LateChoice, resolutionWord } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import { issueAbout } from "../../lib/payouts";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { confirm } from "../../ui/confirm";
import { Facts, Head, Heading, Said, Slip } from "../../ui/detail";
import { CircleCheck, TriangleAlert } from "../../ui/icons";
import { Banner, Body, Button, Field, Loading, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const when = (iso: null | string) => {
  if (!iso) return "";
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};

/**
 * UI-SPEC 4.4 items 131 and 132: one payment issue in plain words. For a
 * payment that came after its sale ran out, the choice: take it as
 * payment for the sale, or record that the money went back to the
 * customer. Made once, by a manager or the owner.
 */
export default function PaymentIssue() {
  const { id: issueId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const {
    data: issue,
    problem,
    reload,
  } = useRemote(() => manage.issue(id, issueId), `${id}|${issueId}`);
  const [refunding, setRefunding] = useState(false);
  const [method, setMethod] = useState<"CASH" | "MOMO">("CASH");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payment issue" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (issue === null)
    return <Loading kind="detail" label="Opening the payment issue" />;

  const words = issueWords(issue.kind);
  const late = issue.kind === "LATE_SUCCESS" && issue.status === "OPEN";
  const decides =
    late && business !== null && can(business.role, "sale.approve_override");
  const send = (choice: LateChoice, done: string) => {
    setBusy(true);
    setFailure(undefined);
    manage
      .chooseLate(id, issueId, choice)
      .then(
        () => {
          toast(done);
          setRefunding(false);
          return reload();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const complete = async () => {
    const sure = await confirm({
      title: "Take this payment for the sale?",
      body: "The sale completes now and its goods leave your stock. Do this only if the customer has their goods. It cannot be undone.",
      confirm: "Complete the sale",
      cancel: "Go back",
    });
    if (sure) send({ choice: "COMPLETE" }, "Sale completed.");
  };

  return (
    <Screen
      quiet
      ground="grey"
      title="Payment issue"
      onBack={back}
      onRefresh={reload}
    >
      <Head
        icon={issue.status === "RESOLVED" ? CircleCheck : TriangleAlert}
        title={words.title}
        subtitle={issueAbout(issue)}
        badge={
          issue.status === "RESOLVED"
            ? { text: "Settled", tone: "good" }
            : { text: "Open", tone: "wait" }
        }
      />
      <Slip>
        <Said>{words.means}</Said>
        <Facts
          rows={[
            ["From", issue.payer],
            ["Since", when(issue.createdAt)],
            ...(issue.status === "RESOLVED"
              ? ([
                  ["What was done", resolutionWord(issue.resolution ?? "")],
                  ["Settled", when(issue.resolvedAt)],
                ] as const)
              : []),
          ]}
        />
        {failure ? <Banner tone="warning" text={failure} /> : null}

        {late && !decides ? (
          <Body muted>A manager or the owner decides this.</Body>
        ) : null}
        {decides && !refunding ? (
          <>
            <Heading>If the customer got their goods</Heading>
            {issue.canComplete ? (
              <>
                <Body>The sale completes and its goods leave your stock.</Body>
                <Button
                  label="Take it as payment for the sale"
                  busy={busy}
                  onPress={() => {
                    void complete();
                  }}
                />
              </>
            ) : (
              <Body muted>
                This sale cannot be completed now. Give the money back, or make
                a new sale.
              </Body>
            )}
            <Heading>If the customer left without them</Heading>
            <Body>Give the money back yourself, then record it here.</Body>
            <Button
              label="I gave the money back"
              tone="secondary"
              disabledReason={busy ? "" : undefined}
              onPress={() => {
                setRefunding(true);
              }}
            />
          </>
        ) : null}
        {decides && refunding ? (
          <>
            <Choice
              label="How did you give it back?"
              value={method}
              onChange={setMethod}
              options={[
                { label: "Cash", value: "CASH" },
                { label: "My own mobile money", value: "MOMO" },
              ]}
            />
            <Field
              placeholder="Customer was charged twice"
              label="Note (optional)"
              value={note}
              onChangeText={setNote}
              help="Omari does not send the money for you: give it back first."
              maxLength={300}
            />
            <Button
              label="Record the refund"
              busy={busy}
              onPress={() => {
                send(
                  {
                    choice: "REFUND",
                    method,
                    ...(note.trim() ? { note: note.trim() } : {}),
                  },
                  "Refund recorded.",
                );
              }}
            />
            <Button
              label="Cancel"
              tone="text"
              disabledReason={busy ? "" : undefined}
              onPress={() => {
                setRefunding(false);
              }}
            />
          </>
        ) : null}
      </Slip>
    </Screen>
  );
}
