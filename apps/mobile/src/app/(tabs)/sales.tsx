import { Money, type PayState } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { formatDate, formatTime } from "../../lib/format";
import { sync, useLocal } from "../../lib/runtime";
import { listSales } from "../../lib/sales";
import { Choice } from "../../ui/apply";
import {
  Empty,
  Loading,
  MoneyLine,
  SaleRow,
  Screen,
  type Status,
  StatusBadge,
} from "../../ui/kit";

/** Confirmed is the provider's word; a cash sale is only ever Recorded (UI-SPEC 3.4). */
const PAY_BADGE: Record<PayState, Status> = {
  EXPIRED: "expired",
  FAILED: "failed",
  PAID: "confirmed",
  PAYABLE: "waiting",
  WAITING: "checking",
};
/** A sale that did not take money is not part of the day's total. */
const COUNTS: readonly (null | PayState)[] = [null, "PAID"];

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * UI-SPEC 4.3 item 103: what this phone has sold, today first, with what
 * the day comes to and whether the server has each sale yet. On a shared
 * phone the list can be narrowed to one seller.
 *
 * ponytail: this phone's sales only, the last 500. Every phone's sales
 * for the branch are on the web; the phone joins them with reports
 * (build plan 7.3).
 */
export default function Sales() {
  const sales = useLocal((db) => listSales(db, 500));
  const [when, setWhen] = useState<"all" | "today">("today");
  const [seller, setSeller] = useState("");
  if (sales === null) return <Loading label="Opening your sales" />;

  const today = new Date();
  const sellers = [...new Set(sales.flatMap((sale) => sale.seller ?? []))];
  const shown = sales.filter(
    (sale) =>
      (when === "all" || sameDay(new Date(sale.occurredAt), today)) &&
      (seller === "" || sale.seller === seller),
  );
  const total = Money.sum(
    shown
      .filter((sale) => COUNTS.includes(sale.payState))
      .map((sale) => Money.fromWire(sale.total)),
  );

  return (
    <Screen
      title="Sales"
      subtitle="Made on this phone"
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
    >
      <Choice
        label="Show"
        value={when}
        onChange={setWhen}
        options={[
          { label: "Today", value: "today" },
          { label: "Every day", value: "all" },
        ]}
      />
      {sellers.length > 1 ? (
        <Choice
          label="Sold by"
          value={seller}
          onChange={setSeller}
          options={[
            { label: "Everyone", value: "" },
            ...sellers.map((name) => ({ label: name, value: name })),
          ]}
        />
      ) : null}
      <MoneyLine
        label={`${String(shown.length)} ${shown.length === 1 ? "sale" : "sales"}${when === "today" ? " today" : ""}`}
        amount={Money.format(total)}
        total
      />
      {shown.length === 0 ? (
        <Empty
          text={
            when === "today"
              ? "No sales on this phone today."
              : "No sales on this phone yet."
          }
        />
      ) : (
        shown.map((sale) => {
          const at = new Date(sale.occurredAt);
          return (
            <SaleRow
              key={sale.id}
              number={sale.number}
              amount={Money.format(Money.fromWire(sale.total))}
              time={`${when === "today" ? "" : `${formatDate(at)}, `}${formatTime(at)}${sale.seller ? `, ${sale.seller}` : ""}`}
              onPress={() => {
                router.push(
                  sale.payState && sale.payState !== "PAID"
                    ? `/pay/${sale.id}`
                    : `/sale/${sale.id}`,
                );
              }}
            >
              <StatusBadge
                status={sale.payState ? PAY_BADGE[sale.payState] : "recorded"}
              />
              {sale.sync === "waiting" ? (
                <StatusBadge status="unsynced" />
              ) : null}
              {sale.sync === "rejected" ? (
                <StatusBadge status="attention" />
              ) : null}
              {sale.sync === "held" ? <StatusBadge status="held" /> : null}
            </SaleRow>
          );
        })
      )}
    </Screen>
  );
}
