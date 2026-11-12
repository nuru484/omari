import { type BatchRow, newId } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { manage, stock, useDevice } from "../../lib/runtime";
import {
  batchLine,
  comesTo,
  type TransferLineDraft,
  transferProblems,
} from "../../lib/stock";
import { Choice } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { type PickedUnit, UnitPicker } from "../../ui/unit-picker";

/** Which batch of a product that keeps batches goes on the transfer. */
function BatchPicker({
  branchId,
  businessId,
  onCancel,
  onPick,
  picked,
}: {
  branchId: string;
  businessId: string;
  onCancel: () => void;
  onPick: (batch: BatchRow | null) => void;
  picked: PickedUnit;
}) {
  const { data, problem, reload } = useRemote(
    () => stock.batches(businessId, { branchId, variantId: picked.variantId }),
    `${businessId}|${branchId}|${picked.variantId}`,
  );
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Screen title="Which batch?" subtitle={picked.name} onBack={onCancel}>
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Finding its batches" />
      ) : (
        <>
          {data.batches.map((batch) => (
            <Row
              key={batch.id}
              title={`Batch ${batch.number}`}
              detail={batchLine(batch, today)}
              onPress={() => {
                onPick(batch);
              }}
            />
          ))}
          <Row
            title="Stock with no batch"
            detail="Received before batches were kept"
            onPress={() => {
              onPick(null);
            }}
          />
        </>
      )}
    </Screen>
  );
}

/**
 * UI-SPEC 4.6 item 172: send stock from this phone's branch to another.
 * Each item is counted the way it is packed, and names its batch where the
 * product keeps batches. It leaves this branch's count at once and joins
 * the other's when someone there confirms it.
 */
export default function NewTransfer() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const branches = useRemote(() => manage.branches(id), id);
  // One id for this form: sent twice, it is one transfer.
  const [transferId] = useState(newId);
  const [to, setTo] = useState<null | string>(null);
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<TransferLineDraft[]>([]);
  const [picking, setPicking] = useState(false);
  const [batching, setBatching] = useState<null | PickedUnit>(null);
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const add = (picked: PickedUnit, batch: BatchRow | null) => {
    setLines((now) => [
      ...now,
      {
        baseUnit: picked.baseUnit,
        batch: batch ? { id: batch.id, number: batch.number } : null,
        count: "",
        id: newId(),
        name: picked.name,
        unit: picked.unit,
      },
    ]);
  };
  if (batching)
    return (
      <BatchPicker
        branchId={branchId}
        businessId={id}
        picked={batching}
        onCancel={() => {
          setBatching(null);
        }}
        onPick={(batch) => {
          add(batching, batch);
          setBatching(null);
        }}
      />
    );
  if (picking)
    return (
      <UnitPicker
        businessId={id}
        title="What are you sending?"
        onCancel={() => {
          setPicking(false);
        }}
        onPick={(picked) => {
          setPicking(false);
          if (picked.tracksBatches) setBatching(picked);
          else add(picked, null);
        }}
      />
    );

  const others = (branches.data ?? []).filter(
    (branch) => branch.status === "OPEN" && branch.id !== branchId,
  );
  const wrong = lines.some(
    (line) => Object.keys(transferProblems(line)).length > 0,
  );
  const send = () => {
    setChecked(true);
    if (!to || lines.length === 0 || wrong) return;
    setBusy(true);
    setFailure(undefined);
    stock
      .sendTransfer(id, {
        fromBranchId: branchId,
        lines,
        note,
        toBranchId: to,
        transferId,
      })
      .then(
        (sent) => {
          router.replace(`/manage/stock-transfer?id=${sent.id}`);
        },
        (error: unknown) => {
          setFailure(
            failureCode(error) === "INSUFFICIENT_STOCK"
              ? "This branch does not have that much of something here. Check the counts, or receive the stock first."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Send stock"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Send it" busy={busy} onPress={send} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {branches.problem ? (
        <LoadProblem
          text={branches.problem}
          onRetry={() => void branches.reload()}
        />
      ) : branches.data === null ? (
        <Loading label="Finding your branches" />
      ) : others.length === 0 ? (
        <Banner
          tone="info"
          text="Your business has one branch. Add another branch to send stock to it."
        />
      ) : (
        <Choice
          label="Send to"
          value={to}
          onChange={setTo}
          options={others.map((branch) => ({
            label: branch.name,
            value: branch.id,
          }))}
        />
      )}
      {checked && !to && others.length > 0 ? (
        <Banner tone="danger" text="Choose the branch it is going to." />
      ) : null}
      {checked && lines.length === 0 ? (
        <Banner tone="danger" text="Add at least one item to send." />
      ) : null}
      {lines.map((line) => {
        const problems = checked ? transferProblems(line) : {};
        const base = comesTo(line);
        return (
          <LineFields
            key={line.id}
            line={line}
            base={base}
            problem={problems.count}
            onCount={(count) => {
              setLines((now) =>
                now.map((held) =>
                  held.id === line.id ? { ...held, count } : held,
                ),
              );
            }}
            onRemove={() => {
              setLines((now) => now.filter((held) => held.id !== line.id));
            }}
          />
        );
      })}
      <Button
        label={lines.length === 0 ? "Add an item" : "Add another item"}
        tone="secondary"
        onPress={() => {
          setPicking(true);
        }}
      />
      <Field
        placeholder="Restocking the Kasoa branch"
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={300}
      />
      <Body muted>
        It leaves this branch&apos;s count as soon as you send it, and joins the
        other branch when someone there confirms what arrived.
      </Body>
    </Screen>
  );
}

function LineFields({
  base,
  line,
  onCount,
  onRemove,
  problem,
}: {
  base: null | string;
  line: TransferLineDraft;
  onCount: (count: string) => void;
  onRemove: () => void;
  problem: string | undefined;
}) {
  return (
    <>
      <SectionTitle>{`${line.name}, ${line.unit.name}`}</SectionTitle>
      {line.batch ? <Body muted>{`Batch ${line.batch.number}`}</Body> : null}
      <Field
        placeholder="12"
        label={`How many ${line.unit.name}`}
        value={line.count}
        onChangeText={onCount}
        error={problem}
        {...(base ? { help: `That is ${base}.` } : {})}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Button label="Remove this line" tone="text" onPress={onRemove} />
    </>
  );
}
