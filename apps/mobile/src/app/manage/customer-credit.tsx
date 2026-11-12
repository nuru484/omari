import { ageWord, can, Money, newId, termsWord } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Share } from "react-native";

import { failureCode, failureText } from "../../lib/auth-form";
import {
  entryLine,
  linkAmount,
  owesLine,
  recordRepayment,
  repaymentMessage,
  repaymentUrl,
  typedCedis,
} from "../../lib/credit";
import { formatDate } from "../../lib/format";
import { local, manage, PAY_URL, sync, useShop } from "../../lib/runtime";
import { typedDay } from "../../lib/stock";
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
import { remindOne } from "../../ui/remind";
import { toast } from "../../ui/toast";

/**
 * UI-SPEC 4.4 item 134: what a customer owes, and a link they can pay it
 * by with mobile money. The link is shared through whatever the phone has,
 * with the message shown first. When the customer pays, Omari writes the
 * payment in their credit book; nothing here marks anything paid.
 *
 * Below it, their credit account (UI-SPEC 4.7 items 192, 193 and 195):
 * every entry, cash recorded here, which works with no network, and for a
 * manager a limit, a due date and writing off.
 *
 * The link is shared by the phone's own share sheet, and a reminder
 * (item 194) texts it from Omari for an SMS credit.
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
  const account = useRemote(
    () => manage.creditAccount(id, customerId),
    `${id}|${customerId}`,
  );
  const [typed, setTyped] = useState("");
  const [amountProblem, setAmountProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState<"cash" | "terms" | "write-off" | null>(
    null,
  );
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [formProblems, setFormProblems] = useState<{
    amount?: string;
    dueOn?: string;
    reason?: string;
  }>({});
  // One id a write-off being made: sent twice, it is written off once.
  const [writeOffId, setWriteOffId] = useState(newId);
  const role = business?.role;
  const approved = business?.status === "APPROVED";

  const back = () => {
    if (doing) setDoing(null);
    else router.back();
  };
  const open = (form: "cash" | "terms" | "write-off", start = "") => {
    setAmount(start);
    setReason("");
    setFormProblems({});
    setFailure(undefined);
    setDoing(form);
  };
  /** Cash is kept on the phone and sent when it can be: it works with no network. */
  const takeCash = () => {
    const paid = typedCedis(amount);
    if (paid === null) {
      setFormProblems({
        amount: "Enter what they paid, such as 50 or 120.50.",
      });
      return;
    }
    setBusy(true);
    local((db) => recordRepayment(db, { amount: paid, customerId }))
      .then(async () => {
        toast("Recorded. It reaches Omari when this phone next syncs.");
        setDoing(null);
        await sync().catch(() => undefined);
        await Promise.all([reload(), account.reload()]);
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const cashForm = (
    <Screen
      title="Cash they paid"
      onBack={back}
      footer={
        <Button label="Record the payment" busy={busy} onPress={takeCash} />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body muted>
        Cash, or money they sent you themselves. Omari records it as your
        shop&apos;s own word. It works with no internet.
      </Body>
      <Field
        placeholder="50.00"
        label="Amount paid (GHS)"
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          setFormProblems({});
        }}
        error={formProblems.amount}
        keyboardType="decimal-pad"
        maxLength={12}
        autoFocus
      />
    </Screen>
  );
  if (doing === "cash") return cashForm;
  if (problem)
    return (
      <Screen title="Customer" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
        <Body muted>
          A customer added on this phone a moment ago shows here once the phone
          has synced.
        </Body>
        {approved && role !== undefined && can(role, "credit.collect") ? (
          <Button
            label="Record cash they paid"
            tone="secondary"
            onPress={() => {
              open("cash");
            }}
          />
        ) : null}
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
  const writeOff = () => {
    const off = typedCedis(amount);
    const found = {
      ...(off === null
        ? { amount: "Enter how much to write off, such as 50 or 120.50." }
        : BigInt(off) > BigInt(balance)
          ? {
              amount: `No more than the ${Money.format(Money.fromWire(balance))} they owe.`,
            }
          : {}),
      ...(reason.trim().length < 3
        ? { reason: "Say why, in a few words." }
        : {}),
    };
    setFormProblems(found);
    if (off === null || Object.keys(found).length > 0) return;
    run(async () => {
      await manage.writeOffCredit(id, customerId, {
        amount: off,
        id: writeOffId,
        reason: reason.trim(),
      });
      setWriteOffId(newId());
      setDoing(null);
      await account.reload();
    });
  };
  const saveTerms = () => {
    const limit = amount.trim() === "" ? null : typedCedis(amount);
    const day = dueOn.trim() === "" ? null : typedDay(dueOn);
    const found = {
      ...(amount.trim() !== "" && limit === null
        ? {
            amount:
              "Enter the limit as an amount, such as 500, or leave it empty.",
          }
        : {}),
      ...(dueOn.trim() !== "" && day === null
        ? { dueOn: "Enter the date as year-month-day, such as 2027-01-31." }
        : {}),
    };
    setFormProblems(found);
    if (Object.keys(found).length > 0) return;
    run(async () => {
      await manage.setCreditTerms(id, customerId, { dueOn: day, limit });
      setDoing(null);
      await account.reload();
    });
  };
  if (doing === "write-off")
    return (
      <Screen
        title="Write off"
        subtitle={customer.name}
        onBack={back}
        footer={<Button label="Write it off" busy={busy} onPress={writeOff} />}
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Body muted>
          Writing off forgives a debt you do not expect to be paid. It stays in
          their book as a write-off, with your reason, and cannot be undone.
        </Body>
        <Field
          placeholder="20.00"
          label="Amount to write off (GHS)"
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setFormProblems({});
          }}
          error={formProblems.amount}
          keyboardType="decimal-pad"
          maxLength={12}
        />
        <Field
          placeholder="They have moved away and cannot pay"
          label="Why"
          value={reason}
          onChangeText={(text) => {
            setReason(text);
            setFormProblems({});
          }}
          error={formProblems.reason}
          maxLength={300}
        />
      </Screen>
    );
  if (doing === "terms")
    return (
      <Screen
        title="Limit and due date"
        subtitle={customer.name}
        onBack={back}
        footer={<Button label="Save" busy={busy} onPress={saveTerms} />}
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Body muted>
          A sale on credit that takes them over the limit still goes through,
          and is marked for a manager to look at. Leave either empty to set
          none.
        </Body>
        <Field
          placeholder="500.00"
          label="The most they may owe (GHS)"
          value={amount}
          onChangeText={(text) => {
            setAmount(text);
            setFormProblems({});
          }}
          error={formProblems.amount}
          keyboardType="decimal-pad"
          maxLength={12}
        />
        <Field
          label="What they owe is due on"
          value={dueOn}
          onChangeText={(text) => {
            setDueOn(text);
            setFormProblems({});
          }}
          error={formProblems.dueOn}
          placeholder="2027-01-31"
          maxLength={10}
        />
      </Screen>
    );
  const standing = account.data;
  const cedis = (wire: string) =>
    Money.format(Money.fromWire(wire)).replace(/^GHS\s*/, "");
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

      <SectionTitle>Their credit book</SectionTitle>
      {standing ? (
        <>
          {[
            ageWord(standing.owingSince, new Date()),
            termsWord(standing, new Date().toISOString().slice(0, 10)),
          ]
            .filter(Boolean)
            .map((line) => (
              <Body key={line}>{line}</Body>
            ))}
        </>
      ) : null}
      {approved && collects ? (
        <Button
          label="Record cash they paid"
          tone="secondary"
          onPress={() => {
            open("cash");
          }}
        />
      ) : null}
      {approved && collects && owes ? (
        <Button
          label="Send a reminder"
          tone="secondary"
          onPress={() => {
            setFailure(undefined);
            remindOne(id, customerId).then(
              (said) => {
                if (said) toast(said);
              },
              (error: unknown) => {
                setFailure(failureText(error));
              },
            );
          }}
        />
      ) : null}
      {approved && role !== undefined && can(role, "credit.terms") ? (
        <Button
          label="Limit and due date"
          tone="text"
          onPress={() => {
            setDueOn(standing?.dueOn ?? "");
            open("terms", standing?.limit ? cedis(standing.limit) : "");
          }}
        />
      ) : null}
      {approved &&
      owes &&
      role !== undefined &&
      can(role, "credit.write_off") ? (
        <Button
          label="Write off"
          tone="text"
          onPress={() => {
            open("write-off", cedis(balance));
          }}
        />
      ) : null}
      {account.problem ? (
        <LoadProblem
          text={account.problem}
          onRetry={() => void account.reload()}
        />
      ) : standing === null ? (
        <Loading label="Opening their book" />
      ) : standing.entries.length === 0 ? (
        <Body muted>Nothing in their book yet.</Body>
      ) : (
        <>
          {standing.entries.map((entry) => (
            <Body key={entry.id}>
              {`${formatDate(new Date(entry.at))}. ${entryLine(entry)}`}
            </Body>
          ))}
          {standing.next ? (
            <Body muted>
              The latest 50. Older ones are in Omari on the web.
            </Body>
          ) : null}
        </>
      )}
    </Screen>
  );
}
