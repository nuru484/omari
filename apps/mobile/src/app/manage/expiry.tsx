import {
  type BatchRow,
  batchState,
  batchWord,
  can,
  newId,
  Quantity,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice } from "../../lib/runtime";
import { batchLine, writeOffQuantity } from "../../lib/stock";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Empty,
  Field,
  Loading,
  Group,
  Row,
  Screen,
  SectionTitle,
  Pills,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

type Show = "30" | "60" | "90" | "expired";

const itemName = (batch: BatchRow) =>
  batch.variant ? `${batch.product}, ${batch.variant}` : batch.product;

/**
 * UI-SPEC 4.6 items 166 and 168: what at this phone's branch is past its
 * date or close to it, soonest first. A manager taps an expired batch to
 * write it off, all of it or part. Only products that keep batches show.
 */
export default function Expiry() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  const [show, setShow] = useState<Show>("30");
  const { data, problem, reload } = useRemote(
    () =>
      stock.batches(id, {
        branchId,
        ...(show === "expired" ? { expired: "1" as const } : { within: show }),
      }),
    `${id}|${branchId}|${show}`,
    { keep: "expiry" },
  );
  const [chosen, setChosen] = useState<BatchRow | null>(null);
  // One id a batch chosen: sent twice, it is written off once.
  const [writeOffId, setWriteOffId] = useState(newId);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [amountProblem, setAmountProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const writesOff =
    business !== null &&
    can(business, "stock.write_off") &&
    business.status === "APPROVED";

  const back = () => {
    if (chosen) setChosen(null);
    else router.back();
  };
  const choose = (batch: BatchRow) => {
    setChosen(batch);
    setWriteOffId(newId());
    setTyped(Quantity.format(Quantity.fromWire(batch.onHand)));
    setNote("");
    setAmountProblem(undefined);
    setFailure(undefined);
  };
  const writeOff = async (batch: BatchRow) => {
    const quantity = writeOffQuantity(typed, batch.onHand);
    if (quantity === null) {
      setAmountProblem(
        `Enter how many to write off, up to ${Quantity.format(Quantity.fromWire(batch.onHand))}.`,
      );
      return;
    }
    const sure = await confirm({
      title: `Write off batch ${batch.number}?`,
      body: "It comes off your stock and stays in the record as expired stock written off. This cannot be undone.",
      confirm: "Write off",
      cancel: "Go back",
    });
    if (!sure) return;
    setBusy(true);
    setFailure(undefined);
    stock
      .writeOff(id, {
        batchId: batch.id,
        branchId,
        id: writeOffId,
        note: note.trim() || null,
        quantity,
      })
      .then(
        () => {
          toast("Written off.");
          setChosen(null);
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

  if (chosen)
    return (
      <Screen
        title="Write off expired stock"
        subtitle={itemName(chosen)}
        onBack={back}
        footer={
          <Button
            label="Write off"
            busy={busy}
            onPress={() => {
              void writeOff(chosen);
            }}
          />
        }
      >
        <SectionTitle>{`Batch ${chosen.number}`}</SectionTitle>
        <Body>{batchLine(chosen, today)}</Body>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="6"
          label={`How many ${chosen.baseUnit} to write off`}
          value={typed}
          onChangeText={(text) => {
            setTyped(text);
            setAmountProblem(undefined);
          }}
          error={amountProblem}
          keyboardType="decimal-pad"
          maxLength={12}
        />
        <Field
          placeholder="Past its date, thrown away"
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={300}
        />
      </Screen>
    );

  return (
    <Screen title="Expiry" onBack={back} onRefresh={reload}>
      <Pills
        value={show}
        onChange={setShow}
        options={[
          { label: "Past its date", value: "expired" },
          { label: "Within 30 days", value: "30" },
          { label: "Within 60 days", value: "60" },
          { label: "Within 90 days", value: "90" },
        ]}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Checking dates" />
      ) : data.batches.length === 0 ? (
        <Empty
          text={
            show === "expired"
              ? "Nothing at this branch is past its date."
              : `Nothing at this branch expires within ${show} days.`
          }
        />
      ) : (
        <>
          <Group>
            {data.batches.map((batch) => {
              const expired =
                batchState(batch.expiresOn, today).state === "EXPIRED";
              return (
                <Row
                  key={batch.id}
                  title={itemName(batch)}
                  detail={`Batch ${batch.number}`}
                  end={`${Quantity.format(Quantity.fromWire(batch.onHand))} left`}
                  endNote={batchWord(batch.expiresOn, today)}
                  endTone={expired ? "bad" : "wait"}
                  onPress={() => {
                    if (writesOff && expired) choose(batch);
                    else
                      router.push(
                        `/manage/stock-item?id=${batch.variantId}&name=${encodeURIComponent(itemName(batch))}`,
                      );
                  }}
                />
              );
            })}
          </Group>
          {data.more ? (
            <Body muted>The first 200 batches. Choose a shorter time.</Body>
          ) : null}
        </>
      )}
    </Screen>
  );
}
