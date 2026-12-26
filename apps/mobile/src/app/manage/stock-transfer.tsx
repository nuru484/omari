import {
  ADJUSTMENT_REASONS,
  type AdjustmentReason,
  batchWord,
  can,
  Quantity,
  reasonWord,
  type TransferLineView,
  transferWord,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import { stock, useDevice } from "../../lib/runtime";
import { arrivalLines, sentLine } from "../../lib/stock";
import { Choice } from "../../ui/apply";
import { confirm } from "../../ui/confirm";
import { Facts, Head, Heading, Slip } from "../../ui/detail";
import { Truck, Undo2 } from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Screen,
  SectionTitle,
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
const itemName = (line: TransferLineView) =>
  line.variant ? `${line.product}, ${line.variant}` : line.product;
const typedCount = (text: string): bigint | null => {
  try {
    const count = Quantity.parse(text.trim());
    return count < 0n ? null : count;
  } catch {
    return null;
  }
};

/**
 * UI-SPEC 4.6 items 173 and 174: one transfer. While it is on its way the
 * branch it is going to confirms what arrived, changing a count only where
 * it differs and saying why; a manager can call it back instead.
 */
export default function Transfer() {
  const { id: transferId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const {
    data: transfer,
    problem,
    reload,
  } = useRemote(() => stock.transfer(id, transferId), `${id}|${transferId}`);
  const [confirming, setConfirming] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, AdjustmentReason>>({});
  const [checked, setChecked] = useState(false);
  const [calling, setCalling] = useState(false);
  const [why, setWhy] = useState("");
  const [whyProblem, setWhyProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const back = () => {
    if (confirming) setConfirming(false);
    else if (calling) setCalling(false);
    else router.back();
  };
  if (problem)
    return (
      <Screen title="Transfer" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (transfer === null) return <Loading label="Opening the transfer" />;

  const today = new Date().toISOString().slice(0, 10);
  const onItsWay = transfer.status === "SENT";
  const here = device?.branchId ?? "";
  const role = business?.role;
  const receives =
    onItsWay &&
    here === transfer.to.id &&
    role !== undefined &&
    can(role, "transfer.receive");
  const callsBack = onItsWay && role !== undefined && can(role, "stock.adjust");
  const run = (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(
        () => {
          toast(done);
          setConfirming(false);
          setCalling(false);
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
  const shown = (line: TransferLineView) =>
    counts[line.id] ?? Quantity.format(Quantity.fromWire(line.count));
  const differs = (line: TransferLineView) => {
    const count = typedCount(shown(line));
    return count !== null && count !== BigInt(line.count);
  };
  const confirmArrival = () => {
    setChecked(true);
    const lines = arrivalLines(transfer, counts, reasons);
    if (lines === null) return;
    run(
      () => stock.receiveTransfer(id, transferId, lines),
      "Arrival confirmed.",
    );
  };
  const callBack = async () => {
    if (why.trim().length < 3) {
      setWhyProblem("Say why, in a few words.");
      return;
    }
    const sure = await confirm({
      title: `Call transfer ${transfer.number} back?`,
      body: `Its stock goes back into ${transfer.from.name}'s count. Do this only if the goods have not left, or have come back.`,
      confirm: "Call it back",
      cancel: "Keep it",
    });
    if (sure)
      run(
        () => stock.cancelTransfer(id, transferId, why.trim()),
        "Called back.",
      );
  };

  if (confirming)
    return (
      <Screen
        title="What arrived"
        subtitle={transfer.number}
        onBack={back}
        footer={
          <Button
            label="Confirm what arrived"
            busy={busy}
            onPress={confirmArrival}
          />
        }
      >
        <Body muted>Change a number only where it differs.</Body>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        {transfer.lines.map((line) => (
          <ArrivalFields
            key={line.id}
            line={line}
            value={shown(line)}
            problem={
              checked && typedCount(shown(line)) === null
                ? "Enter how many arrived, such as 3 or 0."
                : undefined
            }
            differs={differs(line)}
            reason={reasons[line.id] ?? "CORRECTION"}
            onCount={(text) => {
              setCounts((now) => ({ ...now, [line.id]: text }));
            }}
            onReason={(reason) => {
              setReasons((now) => ({ ...now, [line.id]: reason }));
            }}
          />
        ))}
      </Screen>
    );

  if (calling)
    return (
      <Screen
        title="Call it back"
        subtitle={transfer.number}
        onBack={back}
        footer={
          <Button
            label="Call it back"
            busy={busy}
            onPress={() => {
              void callBack();
            }}
          />
        }
      >
        <Body>
          {`Its stock goes back into ${transfer.from.name}'s count, and it can no longer be confirmed at ${transfer.to.name}.`}
        </Body>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="Sent to the wrong branch"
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
      title="Transfer"
      onBack={back}
      onRefresh={reload}
      {...(receives
        ? {
            footer: (
              <Button
                label="Confirm what arrived"
                onPress={() => {
                  setChecked(false);
                  setConfirming(true);
                }}
              />
            ),
          }
        : {})}
    >
      <Head
        icon={Truck}
        title={`${transfer.from.name} to ${transfer.to.name}`}
        subtitle={transfer.number}
        badge={
          onItsWay
            ? { text: "On its way", tone: "wait" }
            : transfer.status === "RECEIVED"
              ? { text: "Received", tone: "good" }
              : { text: transferWord(transfer.status), tone: "plain" }
        }
      />
      {onItsWay ? (
        <Body muted>
          {`In neither branch's count until ${transfer.to.name} confirms what arrived.`}
        </Body>
      ) : null}
      <Slip>
        <Facts
          rows={[
            ["Sent", when(transfer.sentAt)],
            ["Sent by", transfer.sentBy],
            [
              transfer.status === "RECEIVED" ? "Received" : "Ended",
              transfer.closedAt ? when(transfer.closedAt) : null,
            ],
            ["By", transfer.closedBy],
            ["Why", transfer.cancelReason],
            ["Note", transfer.note],
          ]}
        />

        <Heading>Items</Heading>
        <Group>
          {transfer.lines.map((line) => {
            const same = line.received === line.baseQuantity;
            return (
              <Row
                key={line.id}
                title={itemName(line)}
                {...(line.batch
                  ? {
                      detail: `Batch ${line.batch.number}, ${batchWord(line.batch.expiresOn, today).toLowerCase()}`,
                    }
                  : {})}
                end={sentLine(line)}
                {...(line.received === null
                  ? {}
                  : same
                    ? { endNote: "All arrived", endTone: "good" as const }
                    : {
                        endNote: `${Quantity.format(Quantity.fromWire(line.received))} arrived${line.reason ? `, ${reasonWord(line.reason).toLowerCase()}` : ""}`,
                        endTone: "bad" as const,
                      })}
              />
            );
          })}
        </Group>
        {callsBack ? (
          <Row
            danger
            icon={Undo2}
            title="Call it back"
            onPress={() => {
              setCalling(true);
            }}
          />
        ) : null}
      </Slip>
    </Screen>
  );
}

function ArrivalFields({
  differs,
  line,
  onCount,
  onReason,
  problem,
  reason,
  value,
}: {
  differs: boolean;
  line: TransferLineView;
  onCount: (text: string) => void;
  onReason: (reason: AdjustmentReason) => void;
  problem: string | undefined;
  reason: AdjustmentReason;
  value: string;
}) {
  return (
    <>
      <SectionTitle>{itemName(line)}</SectionTitle>
      <Field
        placeholder="12"
        label={`How many ${line.unit} arrived`}
        value={value}
        onChangeText={onCount}
        error={problem}
        help={`Sent ${sentLine(line)}${line.batch ? `, batch ${line.batch.number}` : ""}.`}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      {differs ? (
        <Choice
          label="Why it differs"
          value={reason}
          onChange={onReason}
          options={ADJUSTMENT_REASONS.map((option) => ({
            label: reasonWord(option),
            value: option,
          }))}
        />
      ) : null}
    </>
  );
}
