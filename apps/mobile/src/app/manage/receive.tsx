import {
  can,
  Cost,
  DELIVERY_PAYMENT_WORDS,
  DELIVERY_PAYMENTS,
  type DeliveryPayment,
  Money,
  newId,
  Quantity,
  type ReceiptView,
  type SupplierRow,
  zSupplierInput,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { stock, useDevice } from "../../lib/runtime";
import {
  addRestock,
  comesTo,
  lineCost,
  lineProblems,
  marginWords,
  plainCount,
  type ReceiptLineDraft,
} from "../../lib/stock";
import { ItemList } from "../../ui/item-list";
import {
  Banner,
  Body,
  Button,
  Field,
  Group,
  MoneyLine,
  Pills,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";
import { Sheet } from "../../ui/sheet";
import { space } from "../../ui/theme";
import { toast } from "../../ui/toast";

const money = (wire: string) => Money.format(Money.fromWire(wire));

/** UI-SPEC 4.2 item 73: what each line made the branch's stock. */
function Confirmation({ receipt }: { receipt: ReceiptView }) {
  return (
    <Screen
      title="Stock received"
      footer={
        <Button
          label="Done"
          onPress={() => {
            router.back();
          }}
        />
      }
    >
      <Banner
        tone="info"
        text={`${String(receipt.lines.length)} ${receipt.lines.length === 1 ? "item" : "items"} recorded${receipt.supplier ? ` from ${receipt.supplier}` : ""}.`}
      />
      <Group>
        {receipt.lines.map((line) => (
          <Row
            key={line.id}
            title={
              line.variant ? `${line.product}, ${line.variant}` : line.product
            }
            detail={[
              `now ${Quantity.format(Quantity.fromWire(line.onHand))} ${line.baseUnit} on hand`,
              line.averageCost
                ? `${Cost.format(Cost.fromWire(line.averageCost))} each on average`
                : null,
            ]
              .filter(Boolean)
              .join(", ")}
            end={`${Quantity.format(Quantity.fromWire(line.count))} ${line.unit}`}
          />
        ))}
      </Group>
    </Screen>
  );
}

/** One line opened: how many came, what one cost, and what it sells for from now on. */
function EditLine({
  line,
  onChange,
  onClose,
  onRemove,
  prices,
}: {
  line: ReceiptLineDraft | undefined;
  onChange: (with_: Partial<ReceiptLineDraft>) => void;
  onClose: () => void;
  onRemove: () => void;
  /** Whether this person may change selling prices. */
  prices: boolean;
}) {
  // Its words stay while the sheet goes down.
  const [last, setLast] = useState(line);
  if (line && line !== last) setLast(line);
  const shown = line ?? last;
  const problems = shown ? lineProblems(shown) : {};
  const [stops] = Object.values(problems);
  const base = shown && shown.unit.factor !== "1000" ? comesTo(shown) : null;
  return (
    <Sheet
      open={line !== undefined}
      onClose={onClose}
      title={shown ? `${shown.name}, ${shown.unit.name}` : ""}
      footer={
        <>
          <Button
            label="Done"
            {...(stops ? { disabledReason: stops } : {})}
            onPress={onClose}
          />
          <Button label="Take it off" tone="text" onPress={onRemove} />
        </>
      }
    >
      {shown ? (
        <View style={{ gap: space.md }}>
          <Field
            label={`How many ${shown.unit.name}`}
            placeholder="24"
            value={shown.count}
            onChangeText={(count) => {
              onChange({ count });
            }}
            error={problems.count}
            {...(base ? { help: `That is ${base}.` } : {})}
            keyboardType="decimal-pad"
            selectTextOnFocus
            maxLength={12}
          />
          <Field
            label="Cost of one (GHS)"
            placeholder="Not known"
            value={shown.cost}
            onChangeText={(cost) => {
              onChange({ cost });
            }}
            error={problems.cost}
            keyboardType="decimal-pad"
            maxLength={14}
          />
          {prices ? (
            <Field
              label="New selling price (GHS)"
              placeholder={
                shown.priceNow ? `${money(shown.priceNow)} now` : "120.00"
              }
              value={shown.price ?? ""}
              onChangeText={(price) => {
                onChange({ price });
              }}
              error={problems.price}
              help="Leave it empty to keep the price."
              keyboardType="decimal-pad"
              maxLength={14}
            />
          ) : null}
          {marginWords(shown).map((words) => (
            <Body key={words} muted>
              {words}
            </Body>
          ))}
          {/* UI-SPEC 4.6 item 164: only for a product that keeps batches. */}
          {shown.tracksBatches ? (
            <>
              <Field
                label="Batch number"
                placeholder="B2411"
                value={shown.batch}
                onChangeText={(batch) => {
                  onChange({ batch });
                }}
                error={problems.batch}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={60}
              />
              <Field
                label="Last day it may be sold"
                placeholder="2027-03-31"
                value={shown.expiresOn}
                onChangeText={(expiresOn) => {
                  onChange({ expiresOn });
                }}
                error={problems.expiresOn}
                help="Like 2027-03-31. Empty if it does not expire."
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                maxLength={10}
              />
            </>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/** Who it came from: chosen, or added here. */
function PickSupplier({
  businessId,
  onClose,
  onPick,
  open,
}: {
  businessId: string;
  onClose: () => void;
  onPick: (supplier: null | SupplierRow) => void;
  open: boolean;
}) {
  const { data, problem, reload } = useRemote(
    async () => (await stock.suppliers(businessId)).suppliers,
    businessId,
    { keep: "suppliers" },
  );
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [supplierId, setSupplierId] = useState(newId);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const close = () => {
    setAdding(false);
    setFailure(undefined);
    onClose();
  };
  const save = () => {
    const body = {
      contact: null,
      id: supplierId,
      location,
      name,
      note: null,
      phone: phone.trim() || null,
    };
    const read = zSupplierInput.safeParse(body);
    if (!read.success) {
      setFailure(
        read.error.issues.some((issue) => issue.path[0] === "phone")
          ? "Enter a Ghana number, such as 024 123 4567."
          : "Enter the supplier's name.",
      );
      return;
    }
    setBusy(true);
    setFailure(undefined);
    stock
      .addSupplier(businessId, body)
      .then(
        (made) => {
          onPick(made);
          setName("");
          setPhone("");
          setLocation("");
          setSupplierId(newId());
          setAdding(false);
          void reload();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={adding ? "Add a supplier" : "Who did it come from?"}
      footer={
        adding ? (
          <Button label="Save" busy={busy} onPress={save} />
        ) : (
          <Button
            label="Add a new supplier"
            tone="secondary"
            onPress={() => {
              setAdding(true);
            }}
          />
        )
      }
    >
      {(failure ?? problem) ? (
        <Banner tone="danger" text={failure ?? problem ?? ""} />
      ) : null}
      {adding ? (
        <>
          <Field
            label="Name"
            placeholder="Kwame Mensah Wholesale"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            maxLength={120}
          />
          <Field
            label="Phone (if you want)"
            placeholder="024 123 4567"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            maxLength={20}
          />
          <Field
            label="Where they are (if you want)"
            placeholder="Makola, Accra"
            value={location}
            onChangeText={setLocation}
            maxLength={160}
          />
        </>
      ) : (
        <Group>
          <Row
            title="Not named"
            onPress={() => {
              onPick(null);
            }}
          />
          {(data ?? []).map((one) => (
            <Row
              key={one.id}
              dot
              title={one.name}
              {...(one.location ? { detail: one.location } : {})}
              onPress={() => {
                onPick(one);
              }}
            />
          ))}
        </Group>
      )}
    </Sheet>
  );
}

/**
 * UI-SPEC 4.2 item 72: record what came in at this phone's branch. One press
 * puts an item on the delivery; a line opens to say how many, what one cost
 * and what it sells for from now on.
 */
export default function ReceiveStock() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const branchId = device?.branchId ?? "";
  // One id for this form: sent twice, the receipt is kept once.
  const [receiptId] = useState(newId);
  const [supplier, setSupplier] = useState<null | SupplierRow>(null);
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<ReceiptLineDraft[]>([]);
  const [paid, setPaid] = useState("");
  const [paidBy, setPaidBy] = useState<DeliveryPayment>("CASH");
  const [open, setOpen] = useState<"items" | "supplier">();
  const [editing, setEditing] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<null | ReceiptView>(null);

  if (saved) return <Confirmation receipt={saved} />;
  if (open === "items")
    return (
      <ItemList
        title="What came in?"
        empty="You have no counted products yet."
        read={(search) => stock.restock(id, branchId, search)}
        show={(item) => ({
          detail: [
            item.factor === "1000"
              ? item.unit
              : `${item.unit} of ${plainCount(Quantity.fromWire(item.factor))} ${item.baseUnit}`,
            `${Quantity.format(Quantity.fromWire(item.onHand))} left`,
          ].join(", "),
          end: item.lastCost ? money(item.lastCost) : "",
          held: lines.find((line) => line.unit.id === item.unitId)?.count,
          id: item.unitId,
          picture: item.imageUrl,
          title: item.name,
        })}
        onPick={(item) => {
          setLines((now) => addRestock(now, item));
        }}
        onDone={() => {
          setOpen(undefined);
        }}
      />
    );

  const total = Money.sum(lines.map((line) => lineCost(line) ?? Money.of(0n)));
  const unknown = lines.filter((line) => line.cost.trim() === "").length;
  const paidReads = (() => {
    try {
      return paid.trim() === "" || Money.parse(paid) >= 0n;
    } catch {
      return false;
    }
  })();
  const save = () => {
    setChecked(true);
    const wrong = lines.find(
      (line) => Object.keys(lineProblems(line)).length > 0,
    );
    if (wrong) setEditing(wrong.id);
    if (wrong || lines.length === 0 || !paidReads) return;
    setBusy(true);
    setFailure(undefined);
    stock
      .receive(id, {
        branchId,
        lines,
        paid,
        paidBy,
        receiptId,
        reference,
        supplierId: supplier?.id ?? null,
      })
      .then(
        (receipt) => {
          setSaved(receipt);
          toast("Stock received.");
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Receive stock"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Save what came in" busy={busy} onPress={save} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Group>
        <Row
          title="Supplier"
          end={supplier?.name ?? "Choose"}
          onPress={() => {
            setOpen("supplier");
          }}
        />
      </Group>
      <Field
        label="Invoice or waybill number (if you want)"
        placeholder="INV-884"
        value={reference}
        onChangeText={setReference}
        autoCorrect={false}
        maxLength={60}
      />
      <SectionTitle>What came in</SectionTitle>
      {checked && lines.length === 0 ? (
        <Banner tone="danger" text="Add at least one item that came in." />
      ) : null}
      {lines.length > 0 ? (
        <Group>
          {lines.map((line) => {
            const cost = lineCost(line);
            const wrong = Object.values(lineProblems(line))[0];
            const priced = line.price?.trim();
            return (
              <Row
                key={line.id}
                title={`${line.name} x ${line.count || "0"} ${line.unit.name}`}
                {...(wrong
                  ? { detail: wrong }
                  : priced
                    ? { detail: `Will sell at GHS ${priced}` }
                    : {})}
                danger={wrong !== undefined}
                end={cost === null ? "No cost" : Money.format(cost)}
                onPress={() => {
                  setEditing(line.id);
                }}
              />
            );
          })}
        </Group>
      ) : null}
      <Button
        label={lines.length === 0 ? "Add items" : "Add more items"}
        tone="secondary"
        onPress={() => {
          setOpen("items");
        }}
      />
      {lines.length > 0 ? (
        <>
          <MoneyLine total label="Total cost" amount={Money.format(total)} />
          {unknown > 0 ? (
            <Body muted>
              {`${String(unknown)} ${unknown === 1 ? "item has" : "items have"} no cost.`}
            </Body>
          ) : null}
          <Field
            label="Paid now (GHS, if you want)"
            placeholder={Money.format(total).replace("GHS ", "")}
            value={paid}
            onChangeText={setPaid}
            error={paidReads ? undefined : "Enter cedis, such as 500.00."}
            keyboardType="decimal-pad"
            maxLength={14}
          />
          {paid.trim() ? (
            <Pills
              value={paidBy}
              onChange={setPaidBy}
              options={DELIVERY_PAYMENTS.map((value) => ({
                label: DELIVERY_PAYMENT_WORDS[value],
                value,
              }))}
            />
          ) : null}
        </>
      ) : null}
      <EditLine
        line={lines.find((line) => line.id === editing)}
        prices={business !== null && can(business, "price.manage")}
        onChange={(with_) => {
          setLines((now) =>
            now.map((line) =>
              line.id === editing ? { ...line, ...with_ } : line,
            ),
          );
        }}
        onClose={() => {
          setEditing(undefined);
        }}
        onRemove={() => {
          setLines((now) => now.filter((line) => line.id !== editing));
          setEditing(undefined);
        }}
      />
      <PickSupplier
        businessId={id}
        open={open === "supplier"}
        onClose={() => {
          setOpen(undefined);
        }}
        onPick={(one) => {
          setSupplier(one);
          setOpen(undefined);
        }}
      />
    </Screen>
  );
}
