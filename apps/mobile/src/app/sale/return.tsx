import {
  Money,
  newId,
  Quantity,
  refundWord,
  RETURN_REASONS,
  type ReturnReason,
  returnReasonWord,
  returnWorth,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { askOverride, readCounter, typedCount } from "../../lib/counter";
import { returnOf, saleForReturn, sendReturn } from "../../lib/returns";
import { api, local, sync, useLocal } from "../../lib/runtime";
import { Agree, Choice } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Empty,
  Field,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useRemote } from "../../ui/manage";
import { PinField } from "../../ui/pin";
import { toast } from "../../ui/toast";

const count = (wire: bigint | string) =>
  Quantity.format(Quantity.of(BigInt(wire)));

/**
 * UI-SPEC 4.3 items 105 to 107: take goods back. What can still come back
 * is read from the server, so it needs the internet. How many of each,
 * whether it goes back on the shelf, why, and how the money goes back; a
 * return past the shop's limits asks for a manager's PIN.
 */
export default function ReturnItems() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const {
    data: sale,
    problem,
    reload,
  } = useRemote(() => saleForReturn(api, id), id);
  // One id for this screen: a second press sends the same return.
  const [returnId] = useState(newId);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [stock, setStock] = useState<"damaged" | "restock">("restock");
  // For made-to-order items: their ingredients go back only when a manager
  // says they were never made.
  const [unmade, setUnmade] = useState(false);
  // Whoever is at the counter, when they are a manager.
  const managesReturns = useLocal(readCounter)?.mayApprove ?? false;
  const [reason, setReason] = useState<ReturnReason>("CHANGED_MIND");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<"CASH" | "MOMO_SENT">("CASH");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [needsPin, setNeedsPin] = useState(false);
  const [pin, setPin] = useState("");
  const [pinProblem, setPinProblem] = useState<string>();

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Return" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (sale === null) return <Loading label="Opening the sale" />;

  const whole = sale.kind === "AMOUNT_ONLY";
  const left = sale.lines
    .map((line) => ({
      ...line,
      left: BigInt(line.count) - BigInt(line.returned),
    }))
    .filter((line) => line.left > 0n);
  const picks = left.flatMap((line) => {
    const text = counts[line.id]?.trim() ?? "";
    if (text === "") return [];
    const value = typedCount(text);
    return [
      {
        count: value,
        line,
        problem:
          value === null || value === 0n
            ? "Enter how many, such as 1 or 0.5."
            : value > line.left
              ? `Only ${count(line.left)} can still come back.`
              : undefined,
      },
    ];
  });
  const nothing = !whole && picks.length === 0;
  const sound = picks.every((pick) => !pick.problem) && !nothing;
  const chosen = picks.map((pick) => ({
    count: pick.count ?? Quantity.of(0n),
    ingredientsBack: managesReturns && pick.line.made === true && unmade,
    restock: stock === "restock",
    saleLineId: pick.line.id,
  }));
  const worth = sound ? returnWorth(sale, chosen, method) : null;

  const record = (overrideId: null | string) => {
    setBusy(true);
    setFailure(undefined);
    local((db) =>
      sendReturn(
        db,
        api,
        sale.id,
        returnOf(sale, chosen, {
          id: returnId,
          method,
          note,
          overrideId,
          reason,
        }),
      ),
    )
      .then(
        (made) => {
          toast(`${Money.format(Money.fromWire(made.total))} given back.`);
          // The shelf count on this phone follows at the next sync.
          void sync();
          router.back();
        },
        (error: unknown) => {
          if (failureCode(error) === "APPROVAL_REQUIRED") setNeedsPin(true);
          else setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const approve = (typed: string) => {
    setBusy(true);
    setPinProblem(undefined);
    local((db) => askOverride(db, api, typed))
      .then(
        (given) => {
          record(given.overrideId);
        },
        (error: unknown) => {
          setBusy(false);
          setPinProblem(
            failureCode(error) === "FORBIDDEN"
              ? "That is not the PIN of a manager at this branch."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setPin("");
      });
  };

  return (
    <Screen
      title="Return"
      subtitle={`Sale ${sale.number}`}
      onBack={back}
      footer={
        <Button
          label={
            worth
              ? `Record the return, ${Money.format(worth.total)}`
              : "Record the return"
          }
          busy={busy}
          disabledReason={
            needsPin ? "A manager approves this return first." : undefined
          }
          onPress={() => {
            setChecked(true);
            if (worth) record(null);
          }}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {whole ? (
        <Body>
          This sale was an amount with no items, so all of it comes back.
        </Body>
      ) : left.length === 0 ? (
        <Empty text="Everything on this sale has already come back." />
      ) : (
        <>
          <SectionTitle>What came back</SectionTitle>
          {left.map((line) => {
            const pick = picks.find((one) => one.line.id === line.id);
            return (
              <Field
                key={line.id}
                label={line.name}
                value={counts[line.id] ?? ""}
                onChangeText={(text) => {
                  setCounts((held) => ({ ...held, [line.id]: text }));
                }}
                placeholder="0"
                error={checked ? pick?.problem : undefined}
                help={`${count(line.left)} of ${count(line.count)} can come back.`}
                keyboardType="decimal-pad"
                maxLength={12}
              />
            );
          })}
          {checked && nothing ? (
            <Banner
              tone="danger"
              text="Enter how many came back of at least one item."
            />
          ) : null}
          {left.some((line) => !line.made) ? (
            <Choice
              label="The goods"
              value={stock}
              onChange={setStock}
              options={[
                { label: "Go back on the shelf", value: "restock" },
                { label: "Are damaged: not for sale", value: "damaged" },
              ]}
            />
          ) : null}
          {left.some((line) => line.made) ? (
            managesReturns ? (
              <Agree
                label="What was made to order was never made: put its ingredients back in stock"
                checked={unmade}
                onChange={setUnmade}
              />
            ) : (
              <Body muted>
                What is made to order puts nothing back in stock.
              </Body>
            )
          ) : null}
        </>
      )}
      <Choice
        label="Why"
        value={reason}
        onChange={setReason}
        options={RETURN_REASONS.map((option) => ({
          label: returnReasonWord(option),
          value: option,
        }))}
      />
      <Field
        placeholder="Customer brought it back unopened"
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={300}
      />
      <Choice
        label="How the money goes back"
        value={method}
        onChange={setMethod}
        options={[
          { label: "Cash from the till", value: "CASH" },
          { label: "Mobile money you send", value: "MOMO_SENT" },
        ]}
      />
      <Body muted>
        Omari records it. You give the money yourself. What the customer still
        owes on this sale comes off their credit first.
      </Body>
      {worth ? (
        <>
          <MoneyLine
            label="Gives back"
            amount={Money.format(worth.total)}
            total
          />
          {worth.refunds.map((refund) => (
            <MoneyLine
              key={refund.method}
              label={refundWord(refund.method)}
              amount={Money.format(refund.amount)}
            />
          ))}
        </>
      ) : null}
      {needsPin ? (
        <>
          <Banner
            tone="warning"
            text="This return is past what you may take back alone. A manager or the owner types their PIN to approve it."
          />
          <PinField
            label="Manager's PIN"
            value={pin}
            onChange={setPin}
            onFull={approve}
            error={pinProblem}
          />
        </>
      ) : null}
    </Screen>
  );
}
