import { can, Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Share } from "react-native";

import { failureCode, failureText } from "../../lib/auth-form";
import {
  linkAmount,
  owesLine,
  repaymentMessage,
  repaymentUrl,
} from "../../lib/credit";
import { formatDate } from "../../lib/format";
import { manage, PAY_URL, useShop } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/**
 * UI-SPEC 4.4 item 134: what a customer owes, and a link they can pay it
 * by with mobile money. The link is shared through whatever the phone has,
 * with the message shown first. When the customer pays, Omari writes the
 * payment in their credit book; nothing here marks anything paid.
 *
 * ponytail: shared by the phone's own share sheet. Sending it as an SMS
 * from Omari, with its credit use, arrives with messages (build plan 6.3).
 */
export default function CustomerCredit() {
  const { id: customerId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const shop = useShop();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => manage.repayment(id, customerId),
    `${id}|${customerId}`,
  );
  const [typed, setTyped] = useState("");
  const [amountProblem, setAmountProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Customer" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
        <Body muted>
          A customer added on this phone a moment ago shows here once the phone
          has synced.
        </Body>
      </Screen>
    );
  if (data === null) return <Loading label="Opening the customer" />;

  const { balance, customer, link } = data;
  const owes = BigInt(balance) > 0n;
  const collects = business !== null && can(business.role, "credit.collect");
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(() => reload())
      .catch((error: unknown) => {
        setFailure(
          failureCode(error) === "ATTEMPT_IN_PROGRESS"
            ? "The customer is paying this link right now. Wait for it to end."
            : failureCode(error) === "NO_ACTIVE_SETTLEMENT_ACCOUNT"
              ? "Your business has no payout wallet in use yet, so it cannot take mobile money."
              : failureText(error),
        );
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const make = () => {
    const amount = linkAmount(typed, balance);
    if (amount === null) {
      setAmountProblem(
        `Enter an amount up to ${Money.format(Money.fromWire(balance))}, or leave it empty for all of it.`,
      );
      return;
    }
    setAmountProblem(undefined);
    run(async () => {
      await manage.askRepayment(id, customerId, amount);
      setTyped("");
    });
  };
  const cancel = async () => {
    const sure = await confirm({
      title: "Cancel this payment link?",
      body: "The link stops working. You can make a new one at any time.",
      confirm: "Cancel the link",
      cancel: "Keep it",
    });
    if (sure) run(() => manage.cancelRepayment(id, customerId));
  };
  const url = link ? repaymentUrl(PAY_URL, link.path) : "";
  const message = link
    ? repaymentMessage(shop?.business ?? "Your shop", link, url)
    : "";

  return (
    <Screen title={customer.name} onBack={back} onRefresh={reload}>
      <MoneyLine
        label={owes ? "Owes" : owesLine(balance)}
        amount={owes ? Money.format(Money.fromWire(balance)) : ""}
        total
      />
      {failure ? <Banner tone="warning" text={failure} /> : null}

      {link ? (
        <>
          <SectionTitle>Payment link</SectionTitle>
          <MoneyLine
            label={`Link ${link.number}`}
            amount={Money.format(Money.fromWire(link.amount))}
          />
          <Body muted>
            {link.state === "PAYING"
              ? "The customer is paying it now."
              : `Waiting for the customer. It works until ${formatDate(new Date(link.expiresAt))}.`}
          </Body>
          <Body>{message}</Body>
          <Button
            label="Share the link"
            onPress={() => {
              void Share.share({ message }).catch(() => undefined);
            }}
          />
          {collects ? (
            <Button
              label="Cancel the link"
              tone="text"
              disabledReason={
                link.state === "PAYING"
                  ? "The customer is paying it now."
                  : busy
                    ? ""
                    : undefined
              }
              onPress={() => {
                void cancel();
              }}
            />
          ) : null}
          <Body muted>
            When the customer pays, Omari takes it off what they owe by itself.
            Pull down to check.
          </Body>
        </>
      ) : owes && collects ? (
        <>
          <SectionTitle>Ask them to pay by mobile money</SectionTitle>
          <Field
            label="Amount (GHS)"
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setAmountProblem(undefined);
            }}
            placeholder={Money.format(Money.fromWire(balance))}
            error={amountProblem}
            help="Leave empty to ask for all they owe."
            keyboardType="decimal-pad"
            maxLength={12}
          />
          <Button label="Make a payment link" busy={busy} onPress={make} />
          <Body muted>
            You get a link to send them by SMS or WhatsApp. They pay on their
            own phone and approve with their mobile money PIN.
          </Body>
        </>
      ) : (
        <Body muted>
          {owes
            ? "Someone who collects credit can send them a link to pay."
            : "There is nothing to ask them for."}
        </Body>
      )}
    </Screen>
  );
}
