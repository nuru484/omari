import { Money } from "@omari/core";
import { router } from "expo-router";

import { formatDate, formatTime } from "../lib/format";
import { sync, useLocal } from "../lib/runtime";
import { listSales } from "../lib/sales";
import { Empty, Loading, SaleRow, Screen, StatusBadge } from "../ui/kit";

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
            >
              <StatusBadge status="recorded" />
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
