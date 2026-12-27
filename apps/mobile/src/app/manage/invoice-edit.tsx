import {
  type CustomerInvoiceView,
  type CustomerView,
  localPhone,
  Money,
  newId,
  Quantity,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { searchCustomers } from "../../lib/customers";
import {
  addItem,
  dayFrom,
  draftOfInvoice,
  draftProblem,
  emptyInvoice,
  invoiceBody,
  type InvoiceDraft,
  type InvoiceLineDraft,
  lineNet,
  lineProblem,
} from "../../lib/invoices";
import { invoices, local, useDevice } from "../../lib/runtime";
import { ItemList } from "../../ui/item-list";
import {
  Banner,
  Body,
  Button,
  Empty,
  Field,
  Group,
  Loading,
  MoneyLine,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { Sheet } from "../../ui/sheet";
import { space } from "../../ui/theme";

/** Who it is for, from the customers this phone holds. */
function PickCustomer({
  onClose,
  onPick,
  open,
}: {
  onClose: () => void;
  onPick: (customer: CustomerView) => void;
  open: boolean;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<CustomerView[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let current = true;
    void local((db) => searchCustomers(db, text)).then((rows) => {
      if (!current) return;
      // People with a name first, and those kept by their number after.
      const nameless = (one: CustomerView) =>
        Number(!/^\p{L}/u.test(one.name.trim()));
      setFound(rows.sort((a, b) => nameless(a) - nameless(b)));
    });
    return () => {
      current = false;
    };
  }, [open, text]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Who is it for?"
      footer={
        <Button
          label="Add a new customer"
          tone="secondary"
          onPress={() => {
            onClose();
            router.push("/manage/customers");
          }}
        />
      }
    >
      <Field
        hideLabel
        label="Name or number"
        placeholder="Name or number"
        value={text}
        onChangeText={setText}
        autoCorrect={false}
        maxLength={60}
      />
      {found?.length === 0 ? <Empty text="Nobody matches." /> : null}
      <Group>
        {(found ?? []).map((one) => (
          <Row
            key={one.id}
            dot
            title={one.name}
            detail={localPhone(one.phone)}
            onPress={() => {
              onPick(one);
            }}
          />
        ))}
      </Group>
    </Sheet>
  );
}

function EditLine({
  line,
  onChange,
  onClose,
  onRemove,
}: {
  line: InvoiceLineDraft | undefined;
  onChange: (with_: Partial<InvoiceLineDraft>) => void;
  onClose: () => void;
  onRemove: () => void;
}) {
  // Its words stay while the sheet goes down.
  const [last, setLast] = useState(line);
  if (line && line !== last) setLast(line);
  const shown = line ?? last;
  const problem = shown ? lineProblem(shown) : undefined;
  return (
    <Sheet
      open={line !== undefined}
      onClose={onClose}
      title={shown?.unitId ? shown.name : "Something else"}
      footer={
        <>
          <Button
            label="Done"
            {...(problem ? { disabledReason: problem } : {})}
            onPress={onClose}
          />
          <Button label="Take it off" tone="text" onPress={onRemove} />
        </>
      }
    >
      {shown ? (
        <View style={{ gap: space.md }}>
          {shown.unitId ? null : (
            <Field
              label="What it is"
              placeholder="Delivery to Makola"
              value={shown.name}
              onChangeText={(name) => {
                onChange({ name });
              }}
              maxLength={200}
            />
          )}
          <Field
            label={shown.unitId ? `How many ${shown.unit}` : "How many"}
            placeholder="1"
            value={shown.count}
            onChangeText={(count) => {
              onChange({ count });
            }}
            keyboardType="decimal-pad"
            selectTextOnFocus
            maxLength={12}
          />
          <Field
            label="Price of one (GHS)"
            placeholder="50.00"
            value={shown.price}
            onChangeText={(price) => {
              onChange({ price });
            }}
            keyboardType="decimal-pad"
            maxLength={14}
          />
          <Field
            label="Discount (GHS, if you want)"
            placeholder="0.00"
            value={shown.discount}
            onChangeText={(discount) => {
              onChange({ discount });
            }}
            keyboardType="decimal-pad"
            maxLength={14}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

function Editor({
  before,
  kind,
}: {
  before?: CustomerInvoiceView;
  kind: "INVOICE" | "QUOTE";
}) {
  const businessId = useBusiness()?.businessId ?? "";
  const branchId = useDevice()?.branchId ?? "";
  const [draft, setDraft] = useState<InvoiceDraft>(() =>
    before ? draftOfInvoice(before) : emptyInvoice(kind, new Date()),
  );
  const [open, setOpen] = useState<"customer" | "items">();
  const [editing, setEditing] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const word = kind === "QUOTE" ? "quote" : "invoice";
  const set = (with_: Partial<InvoiceDraft>) => {
    setDraft((now) => ({ ...now, ...with_ }));
  };
  const setLines = (
    change: (lines: InvoiceLineDraft[]) => InvoiceLineDraft[],
  ) => {
    setDraft((now) => ({ ...now, lines: change(now.lines) }));
  };
  if (open === "items")
    return (
      <ItemList
        title="Add items"
        empty="You have nothing to sell yet."
        read={(search) =>
          invoices.items(businessId, before?.branchId ?? branchId, search)
        }
        show={(item) => ({
          detail:
            item.onHand === null
              ? item.unit
              : `${item.unit}, ${Quantity.format(Quantity.fromWire(item.onHand))} left`,
          end: Money.format(Money.fromWire(item.price)),
          held: draft.lines.find((line) => line.unitId === item.unitId)?.count,
          id: item.unitId,
          picture: item.imageUrl,
          title: item.name,
        })}
        onPick={(item) => {
          setLines((lines) => addItem(lines, item));
        }}
        onDone={() => {
          setOpen(undefined);
        }}
      />
    );
  const problem = draftProblem(draft, dayFrom(new Date(), 0));
  const save = () => {
    setChecked(true);
    if (problem) return;
    setBusy(true);
    setFailure(undefined);
    invoices
      .save(businessId, invoiceBody(draft, branchId, before))
      .then(
        () => {
          if (before) router.back();
          else router.replace(`/manage/invoice?id=${draft.id}`);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const total = Money.sum(
    draft.lines.map((line) => lineNet(line) ?? Money.of(0n)),
  );
  return (
    <Screen
      title={before ? `Edit the ${word}` : `New ${word}`}
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Save the draft" busy={busy} onPress={save} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {checked && problem ? <Banner tone="danger" text={problem} /> : null}
      <Group>
        <Row
          title="Customer"
          end={draft.customer?.name ?? "Choose"}
          onPress={() => {
            setOpen("customer");
          }}
        />
      </Group>
      <Field
        label={kind === "QUOTE" ? "Good until" : "Due on"}
        placeholder="2027-01-31"
        value={draft.dueOn}
        onChangeText={(dueOn) => {
          set({ dueOn });
        }}
        help="Year, month and day, like 2027-01-31."
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        maxLength={10}
      />
      <SectionTitle>What it is for</SectionTitle>
      {draft.lines.length > 0 ? (
        <Group>
          {draft.lines.map((line) => {
            const net = lineNet(line);
            const wrong = checked ? lineProblem(line) : undefined;
            return (
              <Row
                key={line.id}
                title={`${line.name || "Something else"} x ${line.count || "0"}`}
                {...(wrong ? { detail: wrong } : {})}
                danger={wrong !== undefined}
                end={net === null ? "" : Money.format(net)}
                onPress={() => {
                  setEditing(line.id);
                }}
              />
            );
          })}
        </Group>
      ) : null}
      <Button
        label="Add from your products"
        tone="secondary"
        onPress={() => {
          setOpen("items");
        }}
      />
      <Button
        label="Add something else"
        tone="text"
        onPress={() => {
          const id = newId();
          setLines((lines) => [
            ...lines,
            {
              count: "1",
              discount: "",
              id,
              name: "",
              price: "",
              unit: "item",
              unitId: null,
            },
          ]);
          setEditing(id);
        }}
      />
      {draft.lines.length > 0 ? (
        <>
          <MoneyLine
            total
            label="Before any tax"
            amount={Money.format(total)}
          />
          <Body
            muted
          >{`You see the whole ${word} before anything is sent.`}</Body>
        </>
      ) : null}
      <Field
        label="Their address (if you want)"
        placeholder="Osu, Accra"
        value={draft.address}
        onChangeText={(address) => {
          set({ address });
        }}
        maxLength={300}
      />
      <Field
        label="Note to the customer (if you want)"
        placeholder="Thank you for your order."
        value={draft.note}
        onChangeText={(note) => {
          set({ note });
        }}
        multiline
        maxLength={1000}
      />
      <EditLine
        line={draft.lines.find((line) => line.id === editing)}
        onChange={(with_) => {
          setLines((lines) =>
            lines.map((line) =>
              line.id === editing ? { ...line, ...with_ } : line,
            ),
          );
        }}
        onClose={() => {
          setEditing(undefined);
        }}
        onRemove={() => {
          setLines((lines) => lines.filter((line) => line.id !== editing));
          setEditing(undefined);
        }}
      />
      <PickCustomer
        open={open === "customer"}
        onClose={() => {
          setOpen(undefined);
        }}
        onPick={(customer) => {
          set({ customer });
          setOpen(undefined);
        }}
      />
    </Screen>
  );
}

/** Writing a quote or an invoice on the phone, or changing one not sent yet. */
export default function EditInvoice() {
  const { id, kind } = useLocalSearchParams<{ id?: string; kind?: string }>();
  const businessId = useBusiness()?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () => (id ? invoices.read(businessId, id) : null),
    `${businessId}|${id ?? ""}`,
  );
  if (!id) return <Editor kind={kind === "QUOTE" ? "QUOTE" : "INVOICE"} />;
  if (data) return <Editor kind={data.kind} before={data} />;
  return (
    <Screen
      title="Edit"
      onBack={() => {
        router.back();
      }}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : (
        <Loading kind="detail" label="Opening the draft" />
      )}
    </Screen>
  );
}
