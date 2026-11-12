import {
  can,
  Quantity,
  stocktakeDifference,
  stocktakeFound,
  type StocktakeLineView,
  stocktakeWord,
  stocktakeWorth,
} from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import {
  local,
  localChanged,
  stock,
  useDevice,
  useLocal,
} from "../../lib/runtime";
import { readSheet, sendCounts, unsentCounts } from "../../lib/stocktake";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const when = (iso: null | string) => {
  if (!iso) return "";
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};
const itemName = (line: StocktakeLineView) =>
  [
    line.variant ? `${line.product}, ${line.variant}` : line.product,
    line.batch ? `batch ${line.batch.number}` : null,
  ]
    .filter(Boolean)
    .join(", ");
const amount = (wire: string, unit: string) =>
  `${Quantity.format(Quantity.fromWire(wire))} ${unit}`;

/** One count in a line: with the book and the difference for someone who may post. */
const lineWords = (line: StocktakeLineView) =>
  line.figures
    ? `${itemName(line)}: counted ${amount(line.counted, line.baseUnit)}, book ${amount(line.figures.book, line.baseUnit)}. ${stocktakeDifference(line)}${
        stocktakeWorth(line) ? `, ${stocktakeWorth(line)} at cost` : ""
      }.${
        line.usedIn?.length
          ? ` Used in ${line.usedIn.map((made) => made.name).join(", ")}: check the recipe if this never matches.`
          : ""
      }`
    : `${itemName(line)}: counted ${amount(line.counted, line.baseUnit)}.`;

/**
 * UI-SPEC 4.6 items 180 and 181: one stocktake. Whoever counts carries on
 * counting from here and sends it for review. A manager sees what the
 * count found against the book, the largest differences first, and posts
 * it or cancels it.
 */
export default function Stocktake() {
  const { id: stocktakeId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const {
    data: take,
    problem,
    reload,
  } = useRemote(() => stock.stocktake(id, stocktakeId), `${id}|${stocktakeId}`);
  // Coming back from counting shows what has reached the server.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const sheet = useLocal(readSheet);
  const waiting =
    sheet?.stocktakeId === stocktakeId ? unsentCounts(sheet).length : 0;
  const [cancelling, setCancelling] = useState(false);
  const [why, setWhy] = useState("");
  const [whyProblem, setWhyProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const back = () => {
    if (cancelling) setCancelling(false);
    else router.back();
  };
  if (problem)
    return (
      <Screen title="Stocktake" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (take === null) return <Loading label="Opening the stocktake" />;

  const role = business?.role;
  const here = device?.branchId === take.branch.id;
  const counts = role !== undefined && can(role, "stock.count") && here;
  const posts = role !== undefined && can(role, "stocktake.post");
  const counting = take.status === "COUNTING";
  const inReview = take.status === "IN_REVIEW";
  const mayCancel = counting ? counts : inReview && posts;
  const run = (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(
        () => {
          toast(done);
          setCancelling(false);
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
  /** What this phone counted and has not sent goes first: nothing counted is left behind. */
  const sendWaiting = () =>
    local((db) =>
      sendCounts(db, (takeId, lines) =>
        stock.countStocktake(id, takeId, lines),
      ),
    ).then(localChanged);
  const submit = async () => {
    const sure = await confirm({
      title: "Counting is done?",
      body: "The count goes to a manager to review and post. After this, only a manager can change a count.",
      confirm: "Send for review",
      cancel: "Keep counting",
    });
    if (sure)
      run(
        () => sendWaiting().then(() => stock.submitStocktake(id, stocktakeId)),
        "Sent for review.",
      );
  };
  const post = async () => {
    const sure = await confirm({
      title: `Post stocktake ${take.number}?`,
      body: `${take.summary ? stocktakeFound(take.summary) : ""} Each difference is written into ${take.branch.name}'s stock. What has sold since the count stays sold. A posted count cannot be undone.${
        take.soleCounter
          ? " You counted every line yourself: a count checked by someone else catches more."
          : ""
      }`,
      confirm: "Post the differences",
      cancel: "Not now",
    });
    if (sure) run(() => stock.postStocktake(id, stocktakeId), "Posted.");
  };
  const cancel = () => {
    if (why.trim().length < 3) {
      setWhyProblem("Say why, in a few words.");
      return;
    }
    run(() => stock.cancelStocktake(id, stocktakeId, why.trim()), "Cancelled.");
  };

  if (cancelling)
    return (
      <Screen
        title="Cancel the count"
        subtitle={take.number}
        onBack={back}
        footer={
          <Button label="Cancel the count" busy={busy} onPress={cancel} />
        }
      >
        <Body>
          {`Nothing it counted is written into stock, and it cannot be opened again. A new count can then start at ${take.branch.name}.`}
        </Body>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="Counted the wrong shelf"
          label="Why"
          value={why}
          onChangeText={(text) => {
            setWhy(text);
            setWhyProblem(undefined);
          }}
          error={whyProblem}
          maxLength={300}
        />
      </Screen>
    );

  return (
    <Screen
      title={`Stocktake ${take.number}`}
      subtitle={take.branch.name}
      onBack={back}
      onRefresh={reload}
      {...(counting && counts
        ? {
            footer: (
              <Button
                label={
                  take.counted === 0 ? "Start counting" : "Carry on counting"
                }
                onPress={() => {
                  router.push(`/manage/stocktake-count?id=${stocktakeId}`);
                }}
              />
            ),
          }
        : inReview && posts
          ? {
              footer: (
                <Button
                  label="Post the differences"
                  busy={busy}
                  onPress={() => {
                    void post();
                  }}
                />
              ),
            }
          : {})}
    >
      <Banner
        tone={counting || inReview ? "warning" : "info"}
        text={
          counting
            ? "Counting. Selling can go on: each count is set against the book as it stood when the shelf was looked at."
            : inReview
              ? posts
                ? "Waiting for your review. Look at the differences, then post it."
                : "Waiting for a manager to review and post it."
              : take.status === "POSTED"
                ? `Posted ${when(take.closedAt)}${take.closedBy ? ` by ${take.closedBy}` : ""}.`
                : `${stocktakeWord(take.status)} ${when(take.closedAt)}${take.cancelReason ? `: ${take.cancelReason}` : "."}`
        }
      />
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {waiting > 0 ? (
        <Banner
          tone="offline"
          text={`${String(waiting)} ${waiting === 1 ? "count on this phone has" : "counts on this phone have"} not reached Omari yet.`}
          actionLabel="Send now"
          onAction={() => {
            run(sendWaiting, "Sent.");
          }}
        />
      ) : null}
      <Body muted>
        {`${
          take.whole
            ? "Covers the whole branch"
            : `Covers ${take.categories.map((one) => one.name).join(", ") || "categories since removed"}`
        }. ${String(take.counted)} ${take.counted === 1 ? "count" : "counts"}; it covers ${String(take.inScope)} ${take.inScope === 1 ? "item" : "items"}. Started ${when(take.startedAt)}${take.startedBy ? ` by ${take.startedBy}` : ""}.`}
      </Body>
      {take.note ? <Body>{take.note}</Body> : null}
      {counting && !here ? (
        <Body muted>{`It is counted on a phone at ${take.branch.name}.`}</Body>
      ) : null}

      {take.summary && take.counted > 0 ? (
        <>
          <SectionTitle>
            {take.status === "POSTED" ? "What it found" : "What it has found"}
          </SectionTitle>
          <Body>{stocktakeFound(take.summary)}</Body>
          {take.soleCounter && inReview ? (
            <Banner
              tone="warning"
              text="You counted every line yourself. A count checked by someone other than who counted it catches more."
            />
          ) : null}
        </>
      ) : null}

      <SectionTitle>
        {take.summary ? "Counts and differences" : "What was counted"}
      </SectionTitle>
      {take.lines.length === 0 ? (
        <Body muted>Nothing has been counted yet.</Body>
      ) : (
        take.lines.map((line) => <Body key={line.id}>{lineWords(line)}</Body>)
      )}
      {take.more ? (
        <Body muted>
          The first 500 counts. The rest are in Omari on the web.
        </Body>
      ) : null}

      {counting && counts && take.counted + waiting > 0 ? (
        <Button
          label="Counting is done: send for review"
          tone="secondary"
          busy={busy}
          onPress={() => {
            void submit();
          }}
        />
      ) : null}
      {inReview && posts && here ? (
        <Button
          label="Count an item again"
          tone="secondary"
          onPress={() => {
            router.push(`/manage/stocktake-count?id=${stocktakeId}`);
          }}
        />
      ) : null}
      {mayCancel ? (
        <Button
          label="Cancel the count"
          tone="text"
          onPress={() => {
            setCancelling(true);
          }}
        />
      ) : null}
    </Screen>
  );
}
