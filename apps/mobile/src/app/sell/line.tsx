import { Money, Quantity } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { type LocalItem, unitsOf } from "../../lib/catalogue-local";
import {
  changeLine,
  type DraftLine,
  readDraft,
  typedCount,
  typedMoney,
} from "../../lib/counter";
import { changeDraft, useLocal } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { Button, Field, Loading, MoneyLine, Screen } from "../../ui/kit";

/**
 * UI-SPEC 4.3 item 89: one line of the basket. How many, what it is sold
 * as, and what comes off it.
 */
export default function Line() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const held = useLocal(async (db) => {
    const line = (await readDraft(db)).lines.find((one) => one.id === id);
    return { line, units: line ? await unitsOf(db, line.variantId) : [] };
  });
  // Taken out of the basket while this was open: nothing left to edit.
  const gone = held !== null && !held.line;
  useEffect(() => {
    if (gone) router.back();
  }, [gone]);
  if (!held?.line) return <Loading label="Opening the line" />;
  return <Editor line={held.line} units={held.units} />;
}

function Editor({ line, units }: { line: DraftLine; units: LocalItem[] }) {
  const [count, setCount] = useState(
    Quantity.format(Quantity.fromWire(line.count)),
  );
  const [unitId, setUnitId] = useState(line.unitId);
  const [off, setOff] = useState(
    line.discount === "0"
      ? ""
      : Money.format(Money.fromWire(line.discount)).replace(/[^\d.]/g, ""),
  );
  const [checked, setChecked] = useState(false);

  // A unit no longer sold stays as the line has it.
  const soldAs = units.find((unit) => unit.unitId === unitId);
  const price = Money.fromWire(soldAs?.price ?? line.unitPrice);
  const many = typedCount(count);
  const gross = many === null ? null : Money.times(price, many);
  const discount = off.trim() === "" ? Money.of(0n) : typedMoney(off);
  const problems = {
    count:
      many === null || many <= 0n
        ? "Enter how many, such as 2 or 0.5."
        : undefined,
    off:
      discount === null
        ? "Enter an amount, such as 2 or 0.50."
        : gross !== null && discount > gross
          ? `No more than the line, ${Money.format(gross)}.`
          : undefined,
  };

  const save = () => {
    setChecked(true);
    if (problems.count || problems.off || many === null || discount === null)
      return;
    void changeDraft((draft) =>
      changeLine(draft, line.id, {
        count: many.toString(),
        discount: discount.toString(),
        ...(soldAs && soldAs.unitId !== line.unitId ? { soldAs } : {}),
      }),
    ).then(() => {
      router.back();
    });
  };

  return (
    <Screen
      title={line.name}
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Done" onPress={save} />}
    >
      <Field
        placeholder="3"
        label={`How many (${soldAs?.unit ?? line.unit})`}
        value={count}
        onChangeText={setCount}
        error={checked ? problems.count : undefined}
        keyboardType="decimal-pad"
        maxLength={12}
        selectTextOnFocus
      />
      {units.length > 1 ? (
        <Choice
          label="Sold as"
          value={unitId}
          onChange={setUnitId}
          options={units.map((unit) => ({
            label: `${unit.unit}, ${Money.format(Money.fromWire(unit.price))}`,
            value: unit.unitId,
          }))}
        />
      ) : null}
      <Field
        placeholder="2.00"
        label="Discount on this line (GHS)"
        value={off}
        onChangeText={setOff}
        error={checked ? problems.off : undefined}
        help="Over your limit, a manager approves it when you charge."
        keyboardType="decimal-pad"
        maxLength={12}
      />
      {gross !== null && discount !== null && discount <= gross ? (
        <MoneyLine
          label="This line"
          amount={Money.format(Money.of(gross - discount))}
          total
        />
      ) : null}
      <Button
        label="Take it out of the basket"
        tone="text"
        onPress={() => {
          // The screen leaves by itself once the line is gone.
          void changeDraft((draft) =>
            changeLine(draft, line.id, { count: "0" }),
          );
        }}
      />
    </Screen>
  );
}
