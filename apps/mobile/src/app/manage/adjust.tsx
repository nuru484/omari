import {
  ADJUSTMENT_REASONS,
  type AdjustmentReason,
  newId,
  Quantity,
  reasonWord,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Field,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { toast } from "../../ui/toast";

const typed = (text: string): bigint | null => {
  try {
    return Quantity.parse(text);
  } catch {
    return null;
  }
};

/**
 * UI-SPEC 4.2 item 74: change stock by hand, with the reason, and set the
 * level this branch calls low. For managers; the server refuses anyone else.
 */
export default function AdjustStock() {
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    onHand?: string;
    reorderAt?: string;
    unit?: string;
  }>();
  const variantId = params.id ?? "";
  const unit = params.unit ?? "piece";
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  // One id for this screen: a second press sends the same change, not another.
  const [adjustmentId] = useState(newId);
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<AdjustmentReason>("DAMAGE");
  const [note, setNote] = useState("");
  const [level, setLevel] = useState(
    params.reorderAt
      ? Quantity.format(Quantity.fromWire(params.reorderAt))
      : "",
  );
  const [problems, setProblems] = useState<{
    level?: string;
    note?: string;
    quantity?: string;
  }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState<"adjust" | "level" | null>(null);

  const run = (kind: "adjust" | "level", work: () => Promise<string>) => {
    setBusy(kind);
    setFailure(undefined);
    work()
      .then(
        (said) => {
          toast(said);
          router.back();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(null);
      });
  };
  const save = () => {
    const by = typed(quantity);
    const found = {
      ...(by === null || by <= 0n
        ? { quantity: "Enter how many, such as 2 or 0.5." }
        : {}),
      ...(reason === "OTHER" && !note.trim() ? { note: "Say why." } : {}),
    };
    setProblems(found);
    if (by === null || Object.keys(found).length > 0) return;
    run("adjust", async () => {
      const { onHand } = await stock.adjust(id, {
        branchId,
        id: adjustmentId,
        note: note.trim() || null,
        quantity: (direction === "remove" ? -by : by).toString(),
        reason,
        variantId,
      });
      return `Now ${Quantity.format(Quantity.fromWire(onHand))} ${unit} on hand.`;
    });
  };
  const saveLevel = (clear: boolean) => {
    const at = clear ? null : typed(level);
    if (!clear && (at === null || at < 0n)) {
      setProblems({ level: "Enter a level, such as 6." });
      return;
    }
    setProblems({});
    run("level", async () => {
      await stock.setThreshold(id, variantId, {
        branchId,
        reorderAt: at === null ? null : at.toString(),
      });
      return clear ? "No low level now." : "Low level saved.";
    });
  };

  return (
    <Screen
      title="Adjust stock"
      subtitle={params.name ?? "Item"}
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Save the change"
          busy={busy === "adjust"}
          onPress={save}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {params.onHand ? (
        <Body>{`${Quantity.format(Quantity.fromWire(params.onHand))} ${unit} on hand now. The change is recorded with your name and the reason.`}</Body>
      ) : null}
      <Choice
        label="Change"
        options={[
          { label: "Take out", value: "remove" },
          { label: "Put in", value: "add" },
        ]}
        value={direction}
        onChange={setDirection}
      />
      <Field
        placeholder="12"
        label={`How many ${unit}`}
        value={quantity}
        onChangeText={setQuantity}
        error={problems.quantity}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Choice
        label="Reason"
        options={ADJUSTMENT_REASONS.map((option) => ({
          label: reasonWord(option),
          value: option,
        }))}
        value={reason}
        onChange={setReason}
      />
      <Field
        placeholder="Counted again after the delivery"
        label={reason === "OTHER" ? "Why" : "Note (if you want)"}
        value={note}
        onChangeText={setNote}
        error={problems.note}
        maxLength={300}
      />

      <SectionTitle>Low level</SectionTitle>
      <Field
        placeholder="10"
        label={`Low at how many ${unit}`}
        value={level}
        onChangeText={setLevel}
        error={problems.level}
        help="It shows as low at this branch once it is at or under this."
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Button
        label="Save the low level"
        tone="secondary"
        busy={busy === "level"}
        onPress={() => {
          saveLevel(false);
        }}
      />
      {params.reorderAt ? (
        <Button
          label="No low level"
          tone="text"
          onPress={() => {
            saveLevel(true);
          }}
        />
      ) : null}
    </Screen>
  );
}
