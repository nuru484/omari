import {
  type CounterTender,
  localPhone,
  methodWord,
  Money,
  newId,
  paidNow,
} from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ApiError } from "../../lib/api";
import { failureCode } from "../../lib/auth-form";
import {
  completeSale,
  type Counter,
  type DraftTender,
  expiredInDraft,
  readCounter,
  stillDue,
  typedMoney,
} from "../../lib/counter";
import { createDigitalFromDraft } from "../../lib/digital";
import {
  api,
  local,
  localChanged,
  sync,
  useLocal,
  useRelease,
  useShop,
} from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Banknote,
  HandCoins,
  Landmark,
  type LucideIcon,
  QrCode,
  Users,
} from "../../ui/icons";
import { Button, Field, Loading, Row, Screen, Group } from "../../ui/kit";
import { Text } from "../../ui/text";
import { color, font, radius, space } from "../../ui/theme";
import { toast } from "../../ui/toast";

/** The server takes at most this many payments on one sale. */
const MOST_TENDERS = 5;

type Way = "CASH" | "CREDIT" | "EXTERNAL" | "QR";
const WAYS: { icon: LucideIcon; label: string; way: Way }[] = [
  { icon: Banknote, label: "Cash", way: "CASH" },
  { icon: QrCode, label: "Mobile money", way: "QR" },
  { icon: HandCoins, label: "Credit", way: "CREDIT" },
  { icon: Landmark, label: "Transfer", way: "EXTERNAL" },
];

/**
 * UI-SPEC 4.3 items 94 to 99: how the sale is paid. Choose one way, press
 * one button. What is paid short of it all goes on the customer's credit,
 * unless they pay the rest another way now.
 */
export default function Pay() {
  const counter = useLocal(readCounter);
  if (counter === null)
    return <Loading kind="detail" label="Opening the payment" />;
  return <Paying counter={counter} />;
}

function Paying({ counter }: { counter: Counter }) {
  const shop = useShop();
  const online = useNetInfo().isConnected !== false;
  const { updateRequired } = useRelease();
  const { customer, draft, totals } = counter;
  const [tenders, setTenders] = useState<DraftTender[]>([]);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [way, setWay] = useState<Way>("CASH");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState<"check" | "qr" | "sale" | null>(null);
  // What in the basket only has stock past its date left (UI-SPEC item 167):
  // null until asked, empty once the server said none.
  const [stale, setStale] = useState<null | string[]>(null);

  const due = stillDue(totals.total, tenders);
  const mobileOff = updateRequired
    ? "Update Omari to take mobile money."
    : counter.momoPaused
      ? "Mobile money is not working right now."
      : counter.suspended
        ? "Mobile money is off for this business."
        : !online
          ? "Mobile money needs the internet."
          : undefined;
  const blocked = counter.stopped
    ? "Connect to the internet to keep selling."
    : counter.needsApproval
      ? "This discount is more than you may give."
      : stale !== null && stale.length > 0
        ? `Past its date: ${stale.join(", ")}. The owner can sell it.`
        : way === "QR"
          ? mobileOff
          : way === "CREDIT" && !customer
            ? "Choose who is buying."
            : undefined;

  /**
   * Runs `go` unless the sale would take stock past its date and nobody who
   * may allow that has (design 7.6). Online only: with no network the sale
   * goes on, and the server marks it for a manager afterwards.
   */
  const guarded = (go: () => void) => {
    if (!online || draft.kind !== "BASKET" || stale?.length === 0) {
      go();
      return;
    }
    setBusy("check");
    void local((db) => expiredInDraft(db, api))
      // The check could not be made: the sale is not held up for it.
      .catch((): string[] => [])
      .then(async (names) => {
        setBusy(null);
        setStale(names);
        if (names.length === 0) {
          go();
          return;
        }
        if (!counter.mayApprove) return;
        const sure = await confirm({
          title: "Stock past its date",
          body: `Only stock past its date is left of ${names.join(", ")}. Sell it anyway?`,
          confirm: "Sell anyway",
          cancel: "Go back",
        });
        if (sure) {
          setStale([]);
          go();
        }
      });
  };

  const finish = (paid: DraftTender[]) => {
    if (!shop) return;
    setBusy("sale");
    local((db) => completeSale(db, shop.deviceCode, paid))
      .then(
        (sale) => {
          localChanged();
          void sync();
          router.dismissTo("/sell");
          router.push(`/sell/done?id=${sale.id}`);
        },
        (error: unknown) => {
          toast(
            error instanceof Error &&
              error.message === "OFFLINE_WINDOW_EXCEEDED"
              ? "This phone has been offline too long. Connect to the internet to keep selling. Nothing was saved."
              : "Could not record the sale. Nothing was saved. Try again.",
            "error",
          );
        },
      )
      .finally(() => {
        setBusy(null);
      });
  };

  /** Takes what was typed. What is short goes on credit, unless it is paid another way. */
  const take = (method: CounterTender, another = false) => {
    const typed =
      method === "CREDIT" || amount.trim() === "" ? due : typedMoney(amount);
    if (typed === null || typed <= 0n) {
      setProblem("Enter an amount, like 20 or 12.50.");
      return;
    }
    const { onCredit, taken } = paidNow(typed, due);
    if (tenders.length + (onCredit > 0n ? 2 : 1) > MOST_TENDERS) {
      setProblem("A sale takes up to five payments. Remove one to change it.");
      return;
    }
    const later = onCredit > 0n && counter.mayCredit && !another;
    if (later && !customer) {
      router.push("/sell/customer");
      return;
    }
    const next: DraftTender[] = [
      ...tenders,
      {
        amount: Money.toWire(taken),
        id: newId(),
        method,
        reference: method === "EXTERNAL" ? reference.trim() || null : null,
      },
      ...(later
        ? [
            {
              amount: Money.toWire(onCredit),
              id: newId(),
              method: "CREDIT" as const,
              reference: null,
            },
          ]
        : []),
    ];
    setProblem(undefined);
    setAmount("");
    if (onCredit > 0n && !later) {
      setTenders(next);
      return;
    }
    finish(next);
  };

  /**
   * The rest of the sale by mobile money. A digital sale needs the server:
   * it exists there, with its stock held, before the QR shows. Whatever
   * was already taken in cash or on credit goes with it, and stands only
   * once the customer has paid.
   */
  const takeQr = (sellAnyway = false) => {
    if (!shop) return;
    setBusy("qr");
    local((db) =>
      createDigitalFromDraft(db, api, shop.deviceCode, tenders, {
        sellAnyway,
      }),
    )
      .then(
        (sale) => {
          localChanged();
          router.dismissTo("/sell");
          router.push(`/pay/${sale.id}`);
        },
        (error: unknown) => {
          // Not enough free stock by the book: the cashier may know better.
          if (failureCode(error) === "INSUFFICIENT_STOCK" && !sellAnyway) {
            void confirm({
              title: "Not enough in stock",
              body: "The book says there is not enough of something in this basket, or another sale is holding it. If it is on the shelf, you can sell anyway where your business allows it.",
              confirm: "Sell anyway",
              cancel: "Go back",
            }).then((yes) => {
              if (yes) takeQr(true);
            });
            return;
          }
          toast(
            error instanceof ApiError
              ? error.message
              : "Could not start the payment. Nothing was saved. Try again.",
            "error",
          );
        },
      )
      .finally(() => {
        setBusy(null);
      });
  };

  const typed =
    way === "CASH" || way === "EXTERNAL" ? typedMoney(amount) : null;
  const short =
    typed !== null && typed > 0n ? paidNow(typed, due).onCredit : Money.of(0n);
  const part = short > 0n;
  const money = Money.format(due);
  const go = () => {
    guarded(() => {
      if (totals.total === 0n) finish([]);
      else if (way === "QR") takeQr();
      else take(way);
    });
  };

  return (
    <Screen
      title="Payment"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label={
            totals.total === 0n
              ? "Record the sale"
              : way === "QR"
                ? "Show QR code"
                : part && !counter.mayCredit
                  ? `Take ${Money.format(Money.of(due - short))}, more to pay`
                  : part && !customer
                    ? "Choose who is buying"
                    : way === "CREDIT"
                      ? `Put ${money} on credit`
                      : `Paid ${Money.format(Money.of(due - short))}`
          }
          busy={busy !== null}
          disabledReason={blocked}
          onPress={go}
        />
      }
    >
      <View style={s.due} accessibilityLiveRegion="polite">
        <Text style={s.dueLabel}>
          {tenders.length === 0 ? "To pay" : "Still to pay"}
        </Text>
        <Text style={s.dueAmount}>{money}</Text>
        {totals.discount > 0n ? (
          <Text style={s.dueLabel}>
            {`${Money.format(totals.discount)} off`}
          </Text>
        ) : null}
      </View>

      <Group>
        {tenders.map((tender) => (
          <Row
            key={tender.id}
            title={`${methodWord(tender.method)}, ${Money.format(Money.fromWire(tender.amount))}`}
            detail="Tap to remove"
            onPress={() => {
              setTenders((held) => held.filter((one) => one.id !== tender.id));
            }}
          />
        ))}
      </Group>

      {totals.total === 0n ? null : (
        <>
          <View style={s.ways} accessibilityRole="radiogroup">
            {WAYS.filter(
              (one) => one.way !== "CREDIT" || counter.mayCredit,
            ).map(({ icon: Icon, label, way: one }) => {
              const on = one === way;
              return (
                <Pressable
                  key={one}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => {
                    setWay(one);
                    setProblem(undefined);
                  }}
                  style={[s.way, on && s.wayOn]}
                >
                  <Icon size={26} color={on ? color.link : color.muted} />
                  <Text style={[s.wayText, on && s.wayTextOn]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          {way === "CASH" || way === "EXTERNAL" ? (
            <>
              <Field
                label="Amount paid (leave empty for all)"
                value={amount}
                onChangeText={(text) => {
                  setAmount(text);
                  setProblem(undefined);
                }}
                placeholder={money}
                error={problem}
                keyboardType="decimal-pad"
                maxLength={12}
                {...(part && counter.mayCredit
                  ? {
                      help: `${Money.format(short)} goes on ${customer ? `${customer.name}'s` : "the customer's"} credit.`,
                    }
                  : {})}
              />
              {part && counter.mayCredit ? (
                <Button
                  label="They pay the rest another way now"
                  tone="secondary"
                  onPress={() => {
                    guarded(() => {
                      take(way, true);
                    });
                  }}
                />
              ) : null}
            </>
          ) : null}
          {way === "CREDIT" || part ? (
            <Row
              icon={Users}
              title={customer ? customer.name : "Choose the customer"}
              {...(customer ? { detail: localPhone(customer.phone) } : {})}
              onPress={() => {
                router.push("/sell/customer");
              }}
            />
          ) : null}
          {way === "EXTERNAL" ? (
            <Field
              label="Sent to (optional)"
              placeholder="MoMo 024 123 4567"
              value={reference}
              onChangeText={setReference}
              maxLength={80}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  due: { alignItems: "center", gap: space.xs, paddingVertical: space.md },
  dueAmount: { color: color.text, fontSize: font.hero, fontWeight: "700" },
  dueLabel: { color: color.muted, fontSize: font.body },
  ways: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  way: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: 84,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radius.control,
    borderWidth: 2,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  wayOn: { borderColor: color.primary, backgroundColor: color.primarySoft },
  wayText: { fontSize: font.body, fontWeight: "600", color: color.muted },
  wayTextOn: { color: color.text },
});
