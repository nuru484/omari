import {
  can,
  type CustomerInvoiceView,
  INVOICE_PAYMENT_WORDS,
  INVOICE_PAYMENTS,
  INVOICE_STATE_WORDS,
  type InvoicePaymentMethod,
  Money,
  newId,
  Quantity,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate } from "../../lib/format";
import { invoices, PAY_URL } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Field,
  Group,
  Loading,
  MoneyLine,
  Pills,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { share } from "../../ui/share";
import { Sheet } from "../../ui/sheet";
import { toast } from "../../ui/toast";

const money = (wire: string) => Money.format(Money.fromWire(wire));

/** Money taken for an invoice: all of what is left, or part of it. */
function TakePayment({
  businessId,
  invoice,
  onClose,
  onPaid,
  open,
}: {
  businessId: string;
  invoice: CustomerInvoiceView;
  onClose: () => void;
  onPaid: () => void;
  open: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [method, setMethod] = useState<InvoicePaymentMethod>("CASH");
  const [paymentId, setPaymentId] = useState(newId);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const save = () => {
    const left = Money.fromWire(invoice.left);
    let amount = left;
    try {
      if (typed.trim()) amount = Money.parse(typed);
    } catch {
      amount = Money.of(0n);
    }
    if (amount <= 0n || amount > left) {
      setProblem(
        amount > left
          ? `Only ${money(invoice.left)} is left to pay.`
          : "Enter an amount in cedis, such as 200 or 49.50.",
      );
      return;
    }
    setBusy(true);
    invoices
      .pay(businessId, invoice.id, {
        amount: Money.toWire(amount),
        id: paymentId,
        method,
      })
      .then(
        () => {
          setTyped("");
          setPaymentId(newId());
          toast(`${Money.format(amount)} recorded.`);
          onPaid();
        },
        (error: unknown) => {
          setProblem(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Record a payment"
      footer={<Button label="Record the payment" busy={busy} onPress={save} />}
    >
      <Field
        label="Amount (GHS)"
        placeholder={money(invoice.left).replace("GHS ", "")}
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setProblem(undefined);
        }}
        error={problem}
        help={`Leave it empty for all ${money(invoice.left)}.`}
        keyboardType="decimal-pad"
        maxLength={14}
      />
      <Pills
        value={method}
        onChange={setMethod}
        options={INVOICE_PAYMENTS.map((value) => ({
          label: INVOICE_PAYMENT_WORDS[value],
          value,
        }))}
      />
    </Sheet>
  );
}

/** One quote or invoice: what it is for, what is left, and what to do next. */
export default function Invoice() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const business = useBusiness();
  const businessId = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => invoices.read(businessId, id),
    `${businessId}|${id}`,
    { again: true, keep: "invoice" },
  );
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const back = () => {
    router.back();
  };
  if (!data)
    return (
      <Screen title="Invoice" onBack={back}>
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading kind="detail" label="Opening it" />
        )}
      </Screen>
    );
  const quote = data.kind === "QUOTE";
  const word = quote ? "quote" : "invoice";
  const draft = data.state === "DRAFT";
  const waits = !quote && data.left !== "0";
  const quoteOpen = quote && (data.state === "SENT" || data.state === "LAPSED");
  const act = (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(
        () => {
          if (done) toast(done);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const issue = async () => {
    const sure = await confirm({
      title: `Issue this ${word} for ${money(data.total)}?`,
      body: quote
        ? "It gets its number and can be shared. Nothing leaves your stock."
        : `Its goods leave your stock now, and ${data.customer.name} owes ${money(data.total)}. It cannot be changed after.`,
      confirm: `Issue the ${word}`,
    });
    if (sure)
      act(async () => {
        await invoices.move(businessId, id, "issue");
        await reload();
      }, "Issued. Share it with them.");
  };
  const remove = async () => {
    const sure = await confirm({
      title: "Delete this draft?",
      body: "Nobody was sent it. It is gone for good.",
      confirm: "Delete it",
      tone: "danger",
    });
    if (sure)
      act(async () => {
        await invoices.remove(businessId, id);
        back();
      });
  };
  const send = () => {
    share({
      link: `${PAY_URL.replace(/\/pay$/, "")}${data.path}`,
      title: `Share ${data.number ?? `the ${word}`}`,
      words: `Your ${word} from ${business?.name ?? "the shop"}`,
    });
  };
  return (
    <Screen
      ground="grey"
      title={data.number ?? `Draft ${word}`}
      subtitle={data.customer.name}
      onBack={back}
      onRefresh={reload}
      footer={
        draft ? (
          <>
            <Button
              label={`Issue the ${word}`}
              busy={busy}
              onPress={() => void issue()}
            />
            <Button
              label="Edit"
              tone="secondary"
              onPress={() => {
                router.push(`/manage/invoice-edit?id=${id}`);
              }}
            />
          </>
        ) : waits && business && can(business, "credit.collect") ? (
          <>
            <Button
              label="Record a payment"
              onPress={() => {
                setPaying(true);
              }}
            />
            <Button label="Share it" tone="secondary" onPress={send} />
          </>
        ) : (
          <>
            {quoteOpen ? (
              <Button
                label="Make the invoice"
                busy={busy}
                onPress={() => {
                  act(async () => {
                    const made = await invoices.move(businessId, id, "invoice");
                    router.replace(`/manage/invoice?id=${made.id}`);
                  });
                }}
              />
            ) : null}
            <Button
              label="Share it"
              tone={quoteOpen ? "secondary" : "primary"}
              onPress={send}
            />
          </>
        )
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Group>
        <Row
          title={INVOICE_STATE_WORDS[data.state]}
          detail={`${quote ? "Good until" : "Due"} ${formatDate(new Date(data.dueOn))}`}
          end={money(waits ? data.left : data.total)}
          {...(waits && data.left !== data.total
            ? { endNote: `left of ${money(data.total)}` }
            : {})}
        />
      </Group>
      <SectionTitle>What it is for</SectionTitle>
      <Group>
        {data.lines.map((line) => (
          <Row
            key={line.id}
            title={line.name}
            detail={`${Quantity.format(Quantity.fromWire(line.count))} ${line.unit} at ${money(line.unitPrice)}${line.discount === "0" ? "" : `, less ${money(line.discount)}`}`}
            end={money(line.lineTotal)}
          />
        ))}
      </Group>
      {data.tax ? (
        <MoneyLine
          label={data.tax.inclusive ? "Tax, inside the prices" : "Tax"}
          amount={money(data.tax.total)}
        />
      ) : null}
      <MoneyLine total label="Total" amount={money(data.total)} />
      {data.payments.length > 0 ? (
        <>
          <SectionTitle>Payments</SectionTitle>
          <Group>
            {data.payments.map((payment) => (
              <Row
                key={payment.id}
                title={formatDate(new Date(payment.at))}
                detail={
                  payment.verified
                    ? "Confirmed by the provider"
                    : (payment.note ?? "Recorded by you")
                }
                end={money(payment.amount)}
              />
            ))}
          </Group>
        </>
      ) : null}
      {data.note ? <Body muted>{data.note}</Body> : null}
      {data.voidReason ? (
        <Body muted>{`Cancelled: ${data.voidReason}`}</Body>
      ) : null}
      {draft ? (
        <Button
          label="Delete the draft"
          tone="text"
          onPress={() => void remove()}
        />
      ) : null}
      {quoteOpen ? (
        <Button
          label="They said no"
          tone="text"
          onPress={() => {
            act(async () => {
              await invoices.move(businessId, id, "decline");
              await reload();
            }, "Marked as declined.");
          }}
        />
      ) : null}
      {waits && data.payments.length === 0 ? (
        <Body muted>To cancel an invoice, open Omari on the web.</Body>
      ) : null}
      <TakePayment
        businessId={businessId}
        invoice={data}
        open={paying}
        onClose={() => {
          setPaying(false);
        }}
        onPaid={() => {
          setPaying(false);
          void reload();
        }}
      />
    </Screen>
  );
}
