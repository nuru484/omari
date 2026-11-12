import { type CounterTender, methodWord, Money, newId } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { ApiError } from "../../lib/api";
import { failureCode, failureText } from "../../lib/auth-form";
import {
  askOverride,
  cashGiven,
  completeSale,
  type Counter,
  type DraftTender,
  expiredInDraft,
  readCounter,
  stillDue,
  typedMoney,
} from "../../lib/counter";
import { customerLine } from "../../lib/customers";
import { createDigitalFromDraft } from "../../lib/digital";
import {
  api,
  changeDraft,
  local,
  localChanged,
  sync,
  useLocal,
  useRelease,
  useShop,
} from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Banknote, QrCode } from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  MoneyLine,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { PinField } from "../../ui/pin";
import { Text } from "../../ui/text";
import { color, font, space } from "../../ui/theme";
import { toast } from "../../ui/toast";

/** The server takes at most this many payments on one sale. */
const MOST_TENDERS = 5;

/**
 * UI-SPEC 4.3 items 94 to 99: how the sale is paid. One press pays it all
 * by cash; a smaller amount typed first takes part, and the rest is asked
 * for again, so cash, credit and a transfer mix in any order. A discount
 * over the seller's limit waits for a manager's PIN while online, and is
 * marked for them when there is no network.
 */
export default function Pay() {
  const counter = useLocal(readCounter);
  if (counter === null) return <Loading label="Opening the payment" />;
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
  const [pin, setPin] = useState("");
  const [pinProblem, setPinProblem] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState<"approve" | "check" | "qr" | "sale" | null>(
    null,
  );
  // What in the basket only has stock past its date left (UI-SPEC item 167):
  // null until asked, empty once the server said none.
  const [stale, setStale] = useState<null | string[]>(null);

  const due = stillDue(totals.total, tenders);
  const waitsForManager =
    counter.needsApproval && draft.override === null && online;
  // Stock past its date, found a moment ago, and nobody who may has agreed.
  const waitsForExpired =
    stale !== null && stale.length > 0 && draft.override === null && online;
  const blocked = counter.stopped
    ? "Connect to the internet to keep selling."
    : waitsForManager
      ? "A manager approves the discount first."
      : waitsForExpired
        ? "A manager approves selling stock past its date first."
        : busy
          ? ""
          : undefined;

  /**
   * Runs `go` unless the sale would take stock past its date and nobody who
   * may allow that has (design 7.6). Online only: with no network the sale
   * goes on, and the server marks it for a manager afterwards.
   */
  const guarded = (go: () => void) => {
    if (
      !online ||
      draft.override ||
      draft.kind !== "BASKET" ||
      stale?.length === 0
    ) {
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

  const finish = (paid: DraftTender[], change: Money) => {
    if (!shop) return;
    setBusy("sale");
    local((db) => completeSale(db, shop.deviceCode, paid))
      .then(
        (sale) => {
          localChanged();
          void sync();
          router.dismissTo("/sell");
          router.push(
            `/sell/done?id=${sale.id}&change=${Money.toWire(change)}`,
          );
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

  const take = (method: CounterTender) => {
    const typed = amount.trim() === "" ? due : typedMoney(amount);
    if (typed === null || typed <= 0n) {
      setProblem("Enter an amount, such as 20 or 12.50.");
      return;
    }
    if (method !== "CASH" && typed > due) {
      setProblem(`No more than what is due, ${Money.format(due)}.`);
      return;
    }
    if (method === "CREDIT" && !customer) {
      setProblem("Choose a customer first: credit is always someone's.");
      return;
    }
    if (tenders.length >= MOST_TENDERS) {
      setProblem("A sale takes up to five payments. Remove one to change it.");
      return;
    }
    const { change, taken } = cashGiven(typed, due);
    const next = [
      ...tenders,
      {
        amount: Money.toWire(taken),
        id: newId(),
        method,
        reference: method === "EXTERNAL" ? reference.trim() || null : null,
      },
    ];
    setProblem(undefined);
    setAmount("");
    if (taken < due) {
      setTenders(next);
      return;
    }
    finish(next, change);
  };

  const approve = (typed: string) => {
    setBusy("approve");
    setPinProblem(undefined);
    local((db) => askOverride(db, api, typed))
      .then(
        (given) =>
          changeDraft((current) => ({
            ...current,
            override: { by: given.by, id: given.overrideId },
          })),
        (error: unknown) => {
          setPinProblem(
            failureCode(error) === "FORBIDDEN"
              ? "That is not the PIN of a manager at this branch."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setPin("");
        setBusy(null);
      });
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

  return (
    <Screen
      title="Payment"
      {...(counter.seller ? { subtitle: counter.seller } : {})}
      onBack={() => {
        router.back();
      }}
    >
      <View style={s.due} accessibilityLiveRegion="polite">
        <Text style={s.dueLabel}>
          {tenders.length === 0 ? "To pay" : "Still to pay"}
        </Text>
        <Text style={s.dueAmount}>{Money.format(due)}</Text>
      </View>
      {draft.kind === "AMOUNT_ONLY" ? (
        <MoneyLine
          label={draft.note.trim() || "Quick sale, no items"}
          amount={Money.format(totals.total)}
        />
      ) : totals.discount > 0n ? (
        <MoneyLine
          label="Discount given"
          amount={`-${Money.format(totals.discount)}`}
        />
      ) : null}
      {totals.tax > 0n ? (
        <MoneyLine
          label={totals.taxInclusive ? "Tax, inside the prices" : "Tax, added"}
          amount={Money.format(totals.tax)}
        />
      ) : null}

      {waitsForExpired && !counter.needsApproval ? (
        <>
          <Banner
            tone="warning"
            text={`Only stock past its date is left of ${stale.join(", ")}. A manager or the owner types their PIN to allow selling it.`}
          />
          <PinField
            label="Manager's PIN"
            value={pin}
            onChange={setPin}
            onFull={approve}
            error={pinProblem}
          />
        </>
      ) : null}
      {counter.needsApproval ? (
        draft.override ? (
          <Banner text={`Discount approved by ${draft.override.by}.`} />
        ) : online ? (
          <>
            <Banner
              tone="warning"
              text={
                waitsForExpired
                  ? `This discount is over what you may give alone, and only stock past its date is left of ${stale.join(", ")}. A manager or the owner types their PIN to approve both.`
                  : "This discount is over what you may give alone. A manager or the owner types their PIN to approve it."
              }
            />
            <PinField
              label="Manager's PIN"
              value={pin}
              onChange={setPin}
              onFull={approve}
              error={pinProblem}
            />
          </>
        ) : (
          <Banner
            tone="offline"
            text="No internet, so a manager cannot approve this discount now. The sale will be marked for them to look at."
          />
        )
      ) : null}

      {tenders.map((tender) => (
        <Row
          key={tender.id}
          title={`${methodWord(tender.method)}: ${Money.format(Money.fromWire(tender.amount))}`}
          detail="Tap to remove"
          onPress={() => {
            setTenders((held) => held.filter((one) => one.id !== tender.id));
          }}
        />
      ))}

      {totals.total === 0n ? (
        <Button
          label="Record the sale"
          busy={busy === "sale"}
          disabledReason={blocked}
          onPress={() => {
            guarded(() => {
              finish([], Money.of(0n));
            });
          }}
        />
      ) : (
        <>
          <Field
            label="Amount (GHS)"
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              setProblem(undefined);
            }}
            placeholder={Money.format(due)}
            error={problem}
            help="Leave empty to take all that is due. For cash, type what you were handed to see the change."
            keyboardType="decimal-pad"
            maxLength={12}
          />
          <Button
            icon={Banknote}
            label="Cash"
            busy={busy === "sale" || busy === "check"}
            disabledReason={blocked}
            onPress={() => {
              guarded(() => {
                take("CASH");
              });
            }}
          />
          {/* Second, after cash: UI-SPEC item 94. Last, it sat below the fold. */}
          {/* UI-SPEC item 124: said before the cashier tries it. */}
          {counter.momoPaused ? (
            <Banner
              tone="warning"
              text="Mobile money is not working right now. Omari has paused it until the payment provider is back. Cash and credit still work."
            />
          ) : counter.suspended ? (
            // Says what is off, and never links to or offers buying (design 11.5).
            <Banner
              tone="warning"
              text="Mobile money is off for this business. The owner can see why on the Omari website. Cash and credit still work."
            />
          ) : null}
          <Button
            icon={QrCode}
            label="Mobile money by QR"
            tone="secondary"
            busy={busy === "qr"}
            disabledReason={
              updateRequired
                ? "Update Omari to take mobile money."
                : counter.momoPaused
                  ? "Mobile money is paused. Pull down on Home to check again."
                  : counter.suspended
                    ? "Mobile money is off for this business. Cash still works."
                    : !online
                      ? "Mobile money needs the internet. Cash still works."
                      : blocked
            }
            onPress={() => {
              guarded(() => {
                takeQr();
              });
            }}
          />
          <Body muted>
            {tenders.length > 0
              ? `The QR takes the ${Money.format(due)} still to pay. What you have already taken counts only once the customer has paid.`
              : "The customer scans a code and approves on their own phone. Omari tells you when it is paid."}
          </Body>
          <Button
            label="On credit"
            tone="secondary"
            disabledReason={blocked}
            onPress={() => {
              guarded(() => {
                take("CREDIT");
              });
            }}
          />
          <Row
            title={customer ? customerLine(customer) : "Walk-in"}
            detail={
              customer
                ? "The customer on this sale"
                : "Choose who buys on credit"
            }
            onPress={() => {
              router.push("/sell/customer");
            }}
          />
          <SectionTitle>Paid outside Omari</SectionTitle>
          <Field
            placeholder="MoMo 024 123 4567"
            label="Where the money went (optional)"
            value={reference}
            onChangeText={setReference}
            help="Such as MoMo 024 123 4567 or a bank transfer. Omari cannot check it, so it counts as Recorded."
            maxLength={80}
          />
          <Button
            label="Direct MoMo or transfer"
            tone="secondary"
            disabledReason={blocked}
            onPress={() => {
              guarded(() => {
                take("EXTERNAL");
              });
            }}
          />
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  due: { alignItems: "center", gap: space.xs, paddingVertical: space.lg },
  dueAmount: { color: color.text, fontSize: font.hero, fontWeight: "700" },
  dueLabel: { color: color.muted, fontSize: font.body },
});
