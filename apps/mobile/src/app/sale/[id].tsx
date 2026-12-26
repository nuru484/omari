import { Money } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";

import { saleDetail } from "../../lib/counter";
import {
  local,
  manage,
  RECEIPT_URL,
  shareReceipt,
  useShop,
} from "../../lib/runtime";
import { fromPhone, fromShop } from "../../lib/shown-sale";
import { pick } from "../../ui/confirm";
import { Facts, Head, Heading, Slip } from "../../ui/detail";
import { Link as Pencil, ReceiptText, Share2, Undo2 } from "../../ui/icons";
import { Banner, Button, Loading, Screen, Group, Row } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { shareReceiptPdf } from "../../ui/receipt";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/**
 * UI-SPEC 4.3 item 104: one sale: what was sold, how it was paid, for whom
 * and by whom. This phone's own are read from it, with no network; the
 * rest of the shop's come from the server.
 */
export default function SaleRecord() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const businessId = business?.businessId ?? "";
  const shop = useShop();
  const { data, problem, reload } = useRemote(async () => {
    const mine = await local((db) => saleDetail(db, id));
    return mine
      ? fromPhone(mine, shop, RECEIPT_URL)
      : fromShop(await manage.sale(businessId, id), shop, RECEIPT_URL);
  }, `${businessId}|${id}`);
  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Sale" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (data === null) return <Loading kind="detail" label="Opening the sale" />;
  const { receipt, token } = data;

  return (
    <Screen
      quiet
      ground="grey"
      title="Sale"
      subtitle={receipt.number}
      onBack={back}
      footer={
        <Button
          icon={Share2}
          label="Share receipt"
          onPress={() => {
            if (!token) {
              void shareReceiptPdf(receipt, business?.brand);
              return;
            }
            void pick({
              title: "Share receipt",
              options: [
                { label: "PDF", detail: "A file they can keep or print" },
                { label: "Link", detail: "Opens on their phone" },
              ],
            }).then((at) => {
              if (at === 0) void shareReceiptPdf(receipt, business?.brand);
              if (at === 1) void shareReceipt(receipt.number, token);
            });
          }}
        />
      }
    >
      {data.notice === "rejected" ? (
        <Banner
          tone="danger"
          text="The server did not take this sale. Show it to your manager."
        />
      ) : data.notice === "held" ? (
        <Banner tone="warning" text="A manager must accept this sale." />
      ) : data.notice === "waiting" ? (
        <Banner tone="offline" text="Not synced yet." />
      ) : null}
      <Head
        icon={ReceiptText}
        title={cedis(receipt.total)}
        subtitle={[receipt.when, data.seller].filter(Boolean).join(", ")}
        badge={
          data.notice === null ? { text: "Paid", tone: "good" } : undefined
        }
        acts={[
          ...(data.canAttach
            ? [
                {
                  icon: Pencil,
                  label: "Add items",
                  onPress: () => {
                    router.push(`/sale/attach?id=${id}`);
                  },
                },
              ]
            : []),
          ...(data.canReturn
            ? [
                {
                  icon: Undo2,
                  label: "Return",
                  onPress: () => {
                    router.push(`/sale/return?id=${id}`);
                  },
                },
              ]
            : []),
        ]}
      />
      <Slip>
        <Heading>What was sold</Heading>
        <Group>
          {receipt.lines.length === 0 ? (
            <Row
              title={receipt.note ?? "Quick sale"}
              end={cedis(receipt.total)}
            />
          ) : (
            receipt.lines.map((line, at) => (
              <Row
                key={at}
                title={line.name}
                detail={`${line.count} at ${cedis(line.price)}`}
                end={cedis(line.amount)}
              />
            ))
          )}
        </Group>
        <Heading>Payment</Heading>
        <Facts
          rows={[
            ...receipt.paid.map((one) => [one.how, cedis(one.amount)] as const),
            ["Tax", receipt.tax ? cedis(receipt.tax) : null],
            ["Customer", receipt.customer],
          ]}
        />
      </Slip>
    </Screen>
  );
}
