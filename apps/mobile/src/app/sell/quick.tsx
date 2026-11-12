import { Money } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { typedMoney } from "../../lib/counter";
import { changeDraft } from "../../lib/runtime";
import { Banknote } from "../../ui/icons";
import { Body, Button, Field, Screen } from "../../ui/kit";

/**
 * UI-SPEC 4.3 item 91: a quick sale. An amount with no items, for the
 * moment there is no time to find them. It moves no stock; what was sold
 * can be attached later.
 */
export default function QuickSale() {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const typed = typedMoney(amount);
  const problem =
    typed === null || typed <= 0n
      ? "Enter the amount, such as 20 or 12.50."
      : undefined;

  return (
    <Screen
      title="Quick sale"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          icon={Banknote}
          label={
            typed !== null && typed > 0n
              ? `Charge ${Money.format(typed)}`
              : "Charge"
          }
          onPress={() => {
            setChecked(true);
            if (problem || typed === null) return;
            void changeDraft((draft) => ({
              ...draft,
              amount: typed.toString(),
              kind: "AMOUNT_ONLY",
              note,
              override: null,
            })).then(() => {
              router.push("/sell/pay");
            });
          }}
        />
      }
    >
      <Field
        placeholder="25.00"
        label="Amount (GHS)"
        value={amount}
        onChangeText={setAmount}
        error={checked ? problem : undefined}
        keyboardType="decimal-pad"
        maxLength={12}
        autoFocus
      />
      <Field
        placeholder="Phone charger"
        label="What it was for (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={200}
      />
      <Body muted>
        A quick sale takes nothing from stock. Use it when the queue is long.
      </Body>
    </Screen>
  );
}
