import { methodWord, Money, Quantity } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";

import { saleDetail } from "../../lib/counter";
import { formatDate, formatTime } from "../../lib/format";
import { shareReceipt, useLocal } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Empty,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
  StatusBadge,
} from "../../ui/kit";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/**
 * UI-SPEC 4.3 item 104: one sale this phone made, from what the phone
 * keeps: what was sold, how it was paid, for whom and by whom.
 * A sale the server has can be returned from here, with the internet.
 */
export default function SaleRecord() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const held = useLocal(async (db) => ({ detail: await saleDetail(db, id) }));
  if (held === null) return <Loading label="Opening the sale" />;
  const back = () => {
    router.back();
  };
  if (!held.detail)
    return (
      <Screen title="Sale" onBack={back}>
        <Empty text="This sale is not on this phone." />
      </Screen>
    );
  const { customer, record, sale } = held.detail;
  const at = new Date(sale.occurredAt);
  const token = sale.receiptToken;
  const discount = Money.sum(
    (record?.lines ?? []).map((line) => Money.fromWire(line.discount)),
  );

  return (
    <Screen
      title={`Sale ${sale.number}`}
      subtitle={`${formatDate(at)}, ${formatTime(at)}${sale.seller ? `, ${sale.seller}` : ""}`}
      onBack={back}
    >
      {sale.sync === "rejected" ? (
        <Banner
          tone="danger"
          text={`The server did not take this sale (${sale.rejectCode ?? "no reason given"}). Show it to your manager.`}
        />
      ) : sale.sync === "held" ? (
        <Banner
          tone="warning"
          text="The server is keeping this sale for a manager to accept. Ask them to open Needs attention on the web."
        />
      ) : sale.sync === "waiting" ? (
        <StatusBadge status="unsynced" />
      ) : null}
      {record === null ? (
        <Body muted>Sold before this phone kept each sale's lines.</Body>
      ) : record.lines.length === 0 ? (
        <Body>{record.note ?? "Quick sale, no items"}</Body>
      ) : (
        record.lines.map((line) => (
          <MoneyLine
            key={line.id}
            label={`${line.name}: ${Quantity.format(Quantity.fromWire(line.count))} at ${cedis(line.unitPrice)}`}
            amount={cedis(line.lineTotal)}
          />
        ))
      )}
      {discount > 0n ? (
        <MoneyLine
          label="Discount, already taken off"
          amount={Money.format(discount)}
        />
      ) : null}
      <MoneyLine label="Total" amount={cedis(sale.total)} total />
      {record && record.tenders.length > 0 ? (
        <>
          <SectionTitle>Paid by</SectionTitle>
          {record.tenders.map((tender) => (
            <MoneyLine
              key={tender.id}
              label={`${methodWord(tender.method)}${tender.reference ? `, ${tender.reference}` : ""}`}
              amount={cedis(tender.amount)}
            />
          ))}
        </>
      ) : null}
      {customer ? (
        <>
          <SectionTitle>Customer</SectionTitle>
          <Body>{customer}</Body>
        </>
      ) : null}
      {sale.sync === "synced" &&
      record?.kind === "AMOUNT_ONLY" &&
      record.lines.length === 0 ? (
        <Button
          label="Attach products"
          tone="secondary"
          onPress={() => {
            router.push(`/sale/attach?id=${sale.id}`);
          }}
        />
      ) : null}
      {sale.sync === "synced" && sale.payState === null ? (
        <Button
          label="Return items"
          tone="secondary"
          onPress={() => {
            router.push(`/sale/return?id=${sale.id}`);
          }}
        />
      ) : null}
      {token ? (
        <Button
          label="Share the receipt"
          tone="secondary"
          onPress={() => {
            void shareReceipt(sale.number, token);
          }}
        />
      ) : null}
    </Screen>
  );
}
