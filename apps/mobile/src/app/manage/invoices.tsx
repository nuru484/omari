import {
  INVOICE_STATE_WORDS,
  type InvoiceRow,
  type InvoiceState,
  Money,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate } from "../../lib/format";
import { invoices } from "../../lib/runtime";
import {
  Button,
  Empty,
  Group,
  Loading,
  MoneyLine,
  Pills,
  Row,
  Screen,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const money = (wire: string) => Money.format(Money.fromWire(wire));
const tone = (state: InvoiceState) =>
  state === "OVERDUE"
    ? ("bad" as const)
    : state === "PART_PAID"
      ? ("wait" as const)
      : ("plain" as const);

type Show = "INVOICE" | "OPEN" | "OVERDUE";

/** What customers were asked to pay, and what is past its date. */
export default function Invoices() {
  const id = useBusiness()?.businessId ?? "";
  const [show, setShow] = useState<Show>("INVOICE");
  const filter = show === "INVOICE" ? {} : { show };
  const [older, setOlder] = useState<InvoiceRow[]>([]);
  const [next, setNext] = useState<null | string>();
  const [busy, setBusy] = useState(false);
  const { data, problem, reload } = useRemote(
    async () => {
      setOlder([]);
      setNext(undefined);
      return invoices.list(id, filter);
    },
    `${id}|${show}`,
    { again: true, keep: "invoices" },
  );
  const rows = [...(data?.invoices ?? []), ...older];
  const after = next === undefined ? data?.next : next;
  const more = () => {
    if (!after) return;
    setBusy(true);
    invoices
      .list(id, { ...filter, after })
      .then(
        (page) => {
          setOlder((was) => [...was, ...page.invoices]);
          setNext(page.next);
        },
        (error: unknown) => {
          toast(failureText(error), "error");
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Screen
      title="Customer invoices"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      footer={
        <Button
          label="New invoice"
          onPress={() => {
            router.push("/manage/invoice-edit");
          }}
        />
      }
    >
      <Pills
        value={show}
        onChange={setShow}
        options={[
          { label: "All", value: "INVOICE" },
          { label: "To be paid", value: "OPEN" },
          { label: "Past their date", value: "OVERDUE" },
        ]}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Opening your invoices" />
      ) : (
        <>
          {data.owed.count > 0 ? (
            <>
              <MoneyLine
                total
                label="Waiting to be paid"
                amount={money(data.owed.total)}
              />
              {data.owed.lateCount > 0 ? (
                <MoneyLine
                  label="Past their date"
                  amount={money(data.owed.late)}
                />
              ) : null}
            </>
          ) : null}
          {rows.length === 0 ? (
            <Empty
              text={
                show === "INVOICE"
                  ? "No invoice yet. Send one to a customer with what they want to buy."
                  : "Nothing here."
              }
            />
          ) : (
            <Group>
              {rows.map((row) => (
                <Row
                  key={row.id}
                  dot
                  title={row.customer}
                  detail={`${row.number ?? "Draft"}, due ${formatDate(new Date(row.dueOn))}`}
                  end={money(row.left === "0" ? row.total : row.left)}
                  endNote={INVOICE_STATE_WORDS[row.state]}
                  endTone={tone(row.state)}
                  onPress={() => {
                    router.push(`/manage/invoice?id=${row.id}`);
                  }}
                />
              ))}
            </Group>
          )}
          {after ? (
            <Button label="Older" tone="secondary" busy={busy} onPress={more} />
          ) : null}
        </>
      )}
    </Screen>
  );
}
