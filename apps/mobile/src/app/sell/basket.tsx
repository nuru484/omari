import { countWords, Money, Quantity } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { customerLine } from "../../lib/customers";
import {
  clearDraft,
  type Counter,
  readCounter,
  typedMoney,
} from "../../lib/counter";
import { changeDraft, local, localChanged, useLocal } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Banknote } from "../../ui/icons";
import {
  Button,
  Empty,
  Field,
  Loading,
  MoneyLine,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";

const cedis = (amount: bigint) => Money.format(Money.of(amount));

/** UI-SPEC 4.3 item 90: the basket, with its customer, its discount and what it comes to. */
export default function Basket() {
  const counter = useLocal(readCounter);
  if (counter === null) return <Loading label="Opening the basket" />;
  return <Lines counter={counter} />;
}

function Lines({ counter }: { counter: Counter }) {
  const { draft, totals } = counter;
  const [off, setOff] = useState(
    draft.discount === "0"
      ? ""
      : Money.format(Money.fromWire(draft.discount)).replace(/[^\d.]/g, ""),
  );
  const whole = Money.sum(totals.lines.map((line) => Money.of(line.gross)));
  const typed = off.trim() === "" ? Money.of(0n) : typedMoney(off);
  const problem =
    typed === null
      ? "Enter an amount, such as 2 or 0.50."
      : typed > whole
        ? `No more than the basket, ${cedis(whole)}.`
        : undefined;

  return (
    <Screen
      title="Basket"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          icon={Banknote}
          label={`Charge ${cedis(totals.total)}`}
          disabledReason={
            draft.lines.length === 0
              ? "The basket is empty."
              : problem
                ? "Fix the discount first."
                : undefined
          }
          onPress={() => {
            router.push("/sell/pay");
          }}
        />
      }
    >
      {draft.lines.length === 0 ? (
        <Empty text="Nothing in the basket. Go back and tap an item." />
      ) : (
        <>
          {draft.lines.map((line, at) => {
            const amounts = totals.lines[at];
            const own = BigInt(line.discount);
            return (
              <Row
                key={line.id}
                title={line.name}
                detail={`${countWords(Quantity.fromWire(line.count), line.unit)} at ${Money.format(Money.fromWire(line.unitPrice))}${own > 0n ? `, ${cedis(own)} off` : ""}: ${cedis(amounts?.total ?? 0n)}`}
                onPress={() => {
                  router.push(`/sell/line?id=${line.id}`);
                }}
              />
            );
          })}
          <SectionTitle>Customer</SectionTitle>
          <Row
            title={
              counter.customer ? customerLine(counter.customer) : "Walk-in"
            }
            detail="Needed only to sell on credit"
            onPress={() => {
              router.push("/sell/customer");
            }}
          />
          <SectionTitle>Discount</SectionTitle>
          <Field
            placeholder="5.00"
            label="Off the whole sale (GHS)"
            value={off}
            onChangeText={(text) => {
              setOff(text);
              const amount = text.trim() === "" ? 0n : typedMoney(text);
              if (amount !== null && amount <= whole)
                void changeDraft((current) => ({
                  ...current,
                  discount: amount.toString(),
                  override: null,
                }));
            }}
            error={problem}
            help="Shared over the lines. To discount one item, tap its line."
            keyboardType="decimal-pad"
            maxLength={12}
          />
          <MoneyLine label="Before discount" amount={cedis(totals.subtotal)} />
          {totals.discount > 0n ? (
            <MoneyLine label="Discount" amount={`-${cedis(totals.discount)}`} />
          ) : null}
          {/* UI-SPEC item 90: the tax, where the business charges it. */}
          {totals.tax > 0n ? (
            <MoneyLine
              label={
                totals.taxInclusive ? "Tax, inside the prices" : "Tax, added"
              }
              amount={cedis(totals.tax)}
            />
          ) : null}
          <MoneyLine label="Total" amount={cedis(totals.total)} total />
          <Button
            label="Empty the basket"
            tone="text"
            onPress={() => {
              void confirm({
                title: "Empty the basket?",
                body: "Every line, the discount and the customer are cleared. Nothing is recorded.",
                confirm: "Empty it",
              }).then((yes) => {
                if (!yes) return;
                void local(clearDraft).then(() => {
                  localChanged();
                  router.back();
                });
              });
            }}
          />
        </>
      )}
    </Screen>
  );
}
