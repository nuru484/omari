import { Cost, Money, newId, Quantity, type ReceiptView } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice } from "../../lib/runtime";
import {
  comesTo,
  lineProblems,
  newLine,
  type ReceiptLineDraft,
} from "../../lib/stock";
import {
  Banner,
  Body,
  Button,
  Field,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { UnitPicker } from "../../ui/unit-picker";

/** UI-SPEC 4.2 item 73: what each line made the branch's stock. */
function Confirmation({ receipt }: { receipt: ReceiptView }) {
  return (
    <Screen
      title="Stock received"
      footer={
        <Button
          label="Done"
          onPress={() => {
            router.back();
          }}
        />
      }
    >
      <Banner
        tone="info"
        text={`${String(receipt.lines.length)} ${receipt.lines.length === 1 ? "line" : "lines"} recorded${receipt.supplier ? ` from ${receipt.supplier}` : ""}.`}
      />
      {receipt.lines.map((line) => (
        <Body key={line.id}>
          {[
            `${line.variant ? `${line.product}, ${line.variant}` : line.product}: ${Quantity.format(Quantity.fromWire(line.count))} ${line.unit}`,
            `now ${Quantity.format(Quantity.fromWire(line.onHand))} ${line.baseUnit} on hand`,
            line.averageCost
              ? `${Cost.format(Cost.fromWire(line.averageCost))} each on average`
              : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </Body>
      ))}
    </Screen>
  );
}

/**
 * UI-SPEC 4.2 item 72: record what came in at this phone's branch. Each
 * line is counted the way it came, a carton as a carton, and the phone says
 * how many pieces that is. Scanning to add a line joins when the counter
 * scans (build plan 3.1); until then an item is found by name or barcode.
 */
export default function ReceiveStock() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  // One id for this form: sent twice, the receipt is kept once.
  const [receiptId] = useState(newId);
  const [supplier, setSupplier] = useState("");
  const [lines, setLines] = useState<ReceiptLineDraft[]>([]);
  const [picking, setPicking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<null | ReceiptView>(null);

  if (saved) return <Confirmation receipt={saved} />;
  if (picking)
    return (
      <UnitPicker
        businessId={id}
        title="What came in?"
        onCancel={() => {
          setPicking(false);
        }}
        onPick={({ variantId: _variantId, ...picked }) => {
          setLines((now) => [...now, newLine(picked)]);
          setPicking(false);
        }}
      />
    );

  const change = (lineId: string, with_: Partial<ReceiptLineDraft>) => {
    setLines((now) =>
      now.map((line) => (line.id === lineId ? { ...line, ...with_ } : line)),
    );
  };
  const wrong = lines.some(
    (line) => Object.keys(lineProblems(line)).length > 0,
  );
  const save = () => {
    setChecked(true);
    if (lines.length === 0 || wrong) return;
    setBusy(true);
    setFailure(undefined);
    stock
      .receive(id, { branchId, lines, receiptId, supplier })
      .then(setSaved, (error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Receive stock"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Save what came in" busy={busy} onPress={save} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {checked && lines.length === 0 ? (
        <Banner tone="danger" text="Add at least one item that came in." />
      ) : null}
      <Field
        placeholder="Kwame Mensah Wholesale"
        label="Who it came from (if you want)"
        value={supplier}
        onChangeText={setSupplier}
        autoCapitalize="words"
        maxLength={120}
      />
      {lines.map((line) => {
        const problems = checked ? lineProblems(line) : {};
        const base = comesTo(line);
        return (
          <LineFields
            key={line.id}
            line={line}
            problems={problems}
            base={base}
            onChange={(with_) => {
              change(line.id, with_);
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
    </Screen>
  );
}

function LineFields({
  base,
  line,
  onChange,
  onRemove,
  problems,
}: {
  base: null | string;
  line: ReceiptLineDraft;
  onChange: (with_: Partial<ReceiptLineDraft>) => void;
  onRemove: () => void;
  problems: {
    batch?: string;
    cost?: string;
    count?: string;
    expiresOn?: string;
  };
}) {
  const each = (() => {
    try {
      return line.cost.trim() ? Money.format(Money.parse(line.cost)) : null;
    } catch {
      return null;
    }
  })();
  return (
    <>
      <SectionTitle>{`${line.name}, ${line.unit.name}`}</SectionTitle>
      <Field
        placeholder="24"
        label={`How many ${line.unit.name}`}
        value={line.count}
        onChangeText={(count) => {
          onChange({ count });
        }}
        error={problems.count}
        {...(base ? { help: `That is ${base}.` } : {})}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Field
        placeholder="8.50"
        label={`Cost of one ${line.unit.name} (GHS)`}
        value={line.cost}
        onChangeText={(cost) => {
          onChange({ cost });
        }}
        error={problems.cost}
        help={each ?? "Leave it empty if you do not know it."}
        keyboardType="decimal-pad"
        maxLength={14}
      />
      {/* UI-SPEC 4.6 item 164: only for a product that keeps batches. */}
      {line.tracksBatches ? (
        <>
          <Field
            placeholder="B2411"
            label="Batch number"
            value={line.batch}
            onChangeText={(batch) => {
              onChange({ batch });
            }}
            error={problems.batch}
            help="As printed on the goods."
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={60}
          />
          <Field
            label="Last day it may be sold"
            value={line.expiresOn}
            onChangeText={(expiresOn) => {
              onChange({ expiresOn });
            }}
            error={problems.expiresOn}
            help="Year-month-day, such as 2027-03-31. Leave it empty if it does not expire."
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            maxLength={10}
          />
        </>
      ) : null}
      <Button label="Remove this line" tone="text" onPress={onRemove} />
    </>
  );
}
