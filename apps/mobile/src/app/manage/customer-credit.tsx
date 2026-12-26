import {
  ageWord,
  creditEntryWord,
  can,
  Money,
  newId,
  termsWord,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Share } from "react-native";

import { failureCode, failureText } from "../../lib/auth-form";
import {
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
  Ban,
  Banknote,
  CalendarClock,
  Link as LinkIcon,
  MessageSquare,
  Share2,
} from "../../ui/icons";
import { Facts, Head, Heading, Said } from "../../ui/detail";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Screen,
  Empty,
  Group,
  Row,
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
      <Body muted>Cash, or money they sent you themselves.</Body>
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
        <Body muted>Just added? They show here once the phone has synced.</Body>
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
  if (data === null)
    return <Loading kind="detail" label="Opening the customer" />;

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
        <Body muted>This forgives the debt and cannot be undone.</Body>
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
        <Body muted>Leave empty for no limit.</Body>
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

  const today = new Date().toISOString().slice(0, 10);
  return (
    <Screen
      ground="grey"
      title="Credit"
      subtitle={customer.name}
      onBack={back}
      onRefresh={reload}
      {...(approved && collects
        ? {
            footer: (
              <Button
                icon={Banknote}
                label="Record cash they paid"
                onPress={() => {
                  open("cash");
                }}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="warning" text={failure} /> : null}
      <Head
        title={owes ? Money.format(Money.fromWire(balance)) : owesLine(balance)}
        subtitle={owes ? "Owed to you" : undefined}
        badge={
          owes && standing?.owingSince
            ? {
                text: ageWord(standing.owingSince, new Date()),
                tone: "wait",
              }
            : undefined
        }
        acts={[
          ...(approved && collects && owes
            ? [
                {
                  icon: MessageSquare,
                  label: "Remind",
                  onPress: () => {
                    setFailure(undefined);
                    remindOne(id, customerId).then(
                      (said) => {
                        if (said) toast(said);
                      },
                      (error: unknown) => {
                        setFailure(failureText(error));
                      },
                    );
                  },
                },
              ]
            : []),
          ...(approved && role !== undefined && can(role, "credit.terms")
            ? [
                {
                  icon: CalendarClock,
                  label: "Limit",
                  onPress: () => {
                    setDueOn(standing?.dueOn ?? "");
                    open("terms", standing?.limit ? cedis(standing.limit) : "");
                  },
                },
              ]
            : []),
          ...(approved &&
          owes &&
          role !== undefined &&
          can(role, "credit.write_off")
            ? [
                {
                  icon: Ban,
                  label: "Write off",
                  onPress: () => {
                    open("write-off", cedis(balance));
                  },
                },
              ]
            : []),
        ]}
      />
      {standing && termsWord(standing, today) ? (
        <Facts rows={[["Limit and due date", termsWord(standing, today)]]} />
      ) : null}

      {link ? (
        <>
          <Heading>Payment link</Heading>
          <Facts
            rows={[
              ["Amount", Money.format(Money.fromWire(link.amount))],
              ["Reference", link.number],
              [
                "Where it stands",
                link.state === "PAYING"
                  ? "They are paying now"
                  : `Works until ${formatDate(new Date(link.expiresAt))}`,
              ],
            ]}
          />
          <Said>{message}</Said>
          <Group>
            <Row
              icon={Share2}
              title="Share the link"
              onPress={() => {
                void Share.share({ message }).catch(() => undefined);
              }}
            />
            {collects && link.state !== "PAYING" && !busy ? (
              <Row
                danger
                icon={Ban}
                title="Cancel the link"
                onPress={() => {
                  void cancel();
                }}
              />
            ) : null}
          </Group>
        </>
      ) : owes && collects ? (
        <>
          <Heading>Ask them to pay by mobile money</Heading>
          <Field
            label="Amount (GHS)"
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setAmountProblem(undefined);
            }}
            placeholder={cedis(balance)}
            error={amountProblem}
            help="Leave it empty for all of it."
            keyboardType="decimal-pad"
            maxLength={12}
          />
          <Button
            icon={LinkIcon}
            label="Make a payment link"
            tone="secondary"
            busy={busy}
            onPress={make}
          />
        </>
      ) : null}

      <Heading>History</Heading>
      {account.problem ? (
        <LoadProblem
          text={account.problem}
          onRetry={() => void account.reload()}
        />
      ) : standing === null ? (
        <Loading label="Opening their book" />
      ) : standing.entries.length === 0 ? (
        <Empty text="Nothing in their book yet." />
      ) : (
        <>
          <Group>
            {standing.entries.map((entry) => {
              const off = entry.amount.startsWith("-");
              return (
                <Row
                  key={entry.id}
                  title={creditEntryWord(entry.type)}
                  detail={[
                    formatDate(new Date(entry.at)),
                    entry.sale ? `sale ${entry.sale.number}` : null,
                    entry.note,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  end={`${off ? "-" : "+"}${Money.format(Money.fromWire(entry.amount.replace("-", "")))}`}
                  {...(entry.verified
                    ? { endNote: "Confirmed", endTone: "good" as const }
                    : {})}
                />
              );
            })}
          </Group>
          {standing.next ? (
            <Body muted>Latest 50. Older ones are on the web.</Body>
          ) : null}
        </>
      )}
    </Screen>
  );
}
