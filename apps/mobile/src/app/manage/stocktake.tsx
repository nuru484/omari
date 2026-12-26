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
import { Ban, ClipboardCheck } from "../../ui/icons";
import { Facts, Figures, Head, Heading, Said } from "../../ui/detail";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Screen,
  Group,
  Row,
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
/** One counted item: what was counted against the book, and what the difference is worth. */
function Counted({ line }: { line: StocktakeLineView }) {
  const { figures } = line;
  const used = line.usedIn?.length
    ? `. Used in ${line.usedIn.map((made) => made.name).join(", ")}: check the recipe if this never matches`
    : "";
  return (
    <Row
      title={itemName(line)}
      {...(figures
        ? {
            detail: `Book said ${amount(figures.book, line.baseUnit)}${used}`,
            endNote: [stocktakeDifference(line), stocktakeWorth(line)]
              .filter(Boolean)
              .join(", "),
            endTone:
              figures.book === line.counted
                ? ("good" as const)
                : ("wait" as const),
          }
        : {})}
      end={amount(line.counted, line.baseUnit)}
    />
  );
}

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
      quiet
      ground="grey"
      title="Stocktake"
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
      <Head
        icon={ClipboardCheck}
        title={take.whole ? "Whole branch" : "Some categories"}
        subtitle={`${take.number}, ${take.branch.name}`}
        badge={{
          text: counting
            ? "Counting"
            : inReview
              ? "Waiting for review"
              : take.status === "POSTED"
                ? "Posted"
                : stocktakeWord(take.status),
          tone:
            counting || inReview
              ? "wait"
              : take.status === "POSTED"
                ? "good"
                : "plain",
        }}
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
      <Figures
        items={[
          { label: "Counted", value: String(take.counted) },
          { label: "To count", value: String(take.inScope) },
        ]}
      />
      <Facts
        rows={[
          [
            "Covers",
            take.whole
              ? null
              : take.categories.map((one) => one.name).join(", "),
          ],
          ["Started", when(take.startedAt)],
          ["By", take.startedBy],
          [
            take.status === "POSTED" ? "Posted" : "Ended",
            take.closedAt ? when(take.closedAt) : null,
          ],
          ["Why", take.cancelReason],
          ["Note", take.note],
        ]}
      />
      {counting ? (
        <Body muted>You can keep selling while you count.</Body>
      ) : null}
      {counting && !here ? (
        <Body muted>{`It is counted on a phone at ${take.branch.name}.`}</Body>
      ) : null}

      {take.summary && take.counted > 0 ? (
        <>
          <Heading>What it found</Heading>
          <Said>{stocktakeFound(take.summary)}</Said>
          {take.soleCounter && inReview ? (
            <Banner tone="warning" text="You counted every line yourself." />
          ) : null}
        </>
      ) : null}

      <Heading>
        {take.summary ? "Counts and differences" : "What was counted"}
      </Heading>
      {take.lines.length === 0 ? (
        <Body muted>Nothing has been counted yet.</Body>
      ) : (
        <Group>
          {take.lines.map((line) => (
            <Counted key={line.id} line={line} />
          ))}
        </Group>
      )}
      {take.more ? (
        <Body muted>First 500. The rest are on the web.</Body>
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
        <Row
          danger
          icon={Ban}
          title="Cancel the count"
          onPress={() => {
            setCancelling(true);
          }}
        />
      ) : null}
    </Screen>
  );
}
