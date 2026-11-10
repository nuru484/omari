import { Money, type PayState } from "@omari/core";
import { router } from "expo-router";

import { formatDate, formatTime } from "../lib/format";
import { sync, useLocal } from "../lib/runtime";
import { listSales } from "../lib/sales";
import {
  Empty,
  Loading,
  SaleRow,
  Screen,
  type Status,
  StatusBadge,
} from "../ui/kit";

/** Confirmed is the provider's word; a cash sale is only ever Recorded (UI-SPEC 3.4). */
const PAY_BADGE: Record<PayState, Status> = {
  EXPIRED: "expired",
  FAILED: "failed",
  PAID: "confirmed",
  PAYABLE: "waiting",
  WAITING: "checking",
};

/** What this phone has sold, newest first, and whether the server has each sale yet. */
export default function Sales() {
  const sales = useLocal(listSales);
  if (sales === null) return <Loading label="Opening your sales" />;
  return (
    <Screen
      title="Sales"
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
    >
      {sales.length === 0 ? (
        <Empty text="No sales on this phone yet." />
      ) : (
        sales.map((sale) => {
          const at = new Date(sale.occurredAt);
          return (
            <SaleRow
              key={sale.id}
              number={sale.number}
              amount={Money.format(Money.fromWire(sale.total))}
              time={`${formatDate(at)}, ${formatTime(at)}`}
              onPress={
                sale.payState && sale.payState !== "PAID"
                  ? () => {
                      router.push(`/pay/${sale.id}`);
                    }
                  : undefined
              }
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
            </SaleRow>
          );
        })
      )}
    </Screen>
  );
}
