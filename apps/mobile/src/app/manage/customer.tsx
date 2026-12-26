import {
  can,
  CONSENT_WORDING,
  consentWord,
  type CustomerRecord,
  localPhone,
  Money,
  newId,
  zCustomerEdit,
} from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { failureCode, failureText } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import { manage, sync, useShop } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Facts, Figures, Head, Heading, Said } from "../../ui/detail";
import {
  Ban,
  HandCoins,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  ReceiptText,
} from "../../ui/icons";
import {
  Banner,
  Body,
  Button,
  Empty,
  Field,
  Group,
  Loading,
  Row,
  Screen,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { space } from "../../ui/theme";
import { toast } from "../../ui/toast";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const when = (iso: string) => {
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};

/**
 * UI-SPEC 4.7 items 190 and 191: one customer. Who they are, what they owe,
 * what they bought and what staff wrote down about them; and putting their
 * name or number right. It reads the server, so it needs the network.
 */
export default function Customer() {
  const { id: customerId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => manage.customer(id, customerId),
    `${id}|${customerId}`,
  );
  // Coming back from their credit shows what they now owe.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const [changed, setChanged] = useState<CustomerRecord | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [problems, setProblems] = useState<{ name?: string; phone?: string }>(
    {},
  );
  const shop = useShop();
  // One id an act of consent being recorded: saved twice, it is one event.
  const [actId, setActId] = useState(newId);
  // One id a note being written: saved twice, it is one note.
  const [noteId, setNoteId] = useState(newId);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [noteProblem, setNoteProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // What a save answered with stands until the server is read again.
  const customer = changed?.id === data?.id && changed ? changed : data;

  const back = () => {
    if (editing) setEditing(false);
    else router.back();
  };
  if (problem)
    return (
      <Screen title="Customer" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
        <Body muted>Just added? They show here once the phone has synced.</Body>
      </Screen>
    );
  if (customer === null)
    return <Loading kind="detail" label="Opening the customer" />;

  const writes =
    business !== null &&
    can(business.role, "customer.create") &&
    business.status === "APPROVED" &&
    !customer.anonymised;
  const run = (work: () => Promise<CustomerRecord>, done: string) => {
    setBusy(true);
    setFailure(undefined);
    return work()
      .then(
        (next) => {
          setChanged(next);
          toast(done);
          return true;
        },
        (error: unknown) => {
          if (failureCode(error) === "CONFLICT")
            setProblems({ phone: "Another customer already has that number." });
          else setFailure(failureText(error));
          return false;
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const save = () => {
    const read = zCustomerEdit.safeParse({ name, phone });
    if (!read.success) {
      const about = (field: string) =>
        read.error.issues.some((issue) => issue.path[0] === field);
      setProblems({
        ...(about("name") ? { name: "Enter their name." } : {}),
        ...(about("phone")
          ? { phone: "Enter a Ghana number, such as 024 123 4567." }
          : {}),
      });
      return;
    }
    setProblems({});
    void run(
      () => manage.editCustomer(id, customer.id, read.data),
      "Saved.",
    ).then((saved) => {
      if (!saved) return;
      setEditing(false);
      // The phone's own list hears of the new name or number.
      void sync();
    });
  };
  const addNote = () => {
    if (note.trim() === "") {
      setNoteProblem("Write the note first.");
      return;
    }
    setNoteProblem(undefined);
    void run(
      () =>
        manage.noteCustomer(id, customer.id, { id: noteId, text: note.trim() }),
      "Note saved.",
    ).then((saved) => {
      if (!saved) return;
      setNote("");
      setNoteId(newId());
      setWriting(false);
    });
  };

  /** Staff record what the customer said, after reading the question back. */
  const sayAbout = async (agreed: boolean) => {
    const sure = await confirm(
      agreed
        ? {
            title: "Record that they agreed?",
            body: `Read or show the customer these words, and record it only if they said yes: "${CONSENT_WORDING.text(shop?.business ?? "this shop")}"`,
            confirm: "They agreed",
            cancel: "Cancel",
          }
        : {
            title: "Stop their messages?",
            body: `${customer.name} will get no more offers or news from your business, from this moment. Receipts and reminders of what they owe still reach them.`,
            confirm: "Stop their messages",
            cancel: "Cancel",
          },
    );
    if (!sure) return;
    setBusy(true);
    setFailure(undefined);
    manage
      .setConsent(id, customer.id, {
        agreed,
        id: actId,
        wordingVersion: agreed ? CONSENT_WORDING.version : null,
      })
      .then(
        (consent) => {
          setChanged({ ...customer, consent });
          setActId(newId());
          toast(agreed ? "Recorded." : "Their messages are stopped.");
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  if (editing)
    return (
      <Screen
        title="Change customer"
        subtitle={customer.name}
        onBack={back}
        footer={<Button label="Save changes" busy={busy} onPress={save} />}
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="Kwame Mensah"
          label="Name"
          value={name}
          onChangeText={setName}
          error={problems.name}
          autoCapitalize="words"
          maxLength={120}
        />
        <Field
          placeholder="024 123 4567"
          label="Phone number"
          value={phone}
          onChangeText={(text) => {
            setPhone(text);
            setProblems({});
          }}
          error={problems.phone}
          keyboardType="phone-pad"
          maxLength={16}
        />
      </Screen>
    );

  const owes = BigInt(customer.balance) > 0n;
  const credit = () => {
    router.push(`/manage/customer-credit?id=${customer.id}`);
  };
  return (
    <Screen
      title="Customer"
      onBack={back}
      onRefresh={reload}
      {...(writing
        ? {
            footer: (
              <View style={{ flexDirection: "row", gap: space.md }}>
                <Button
                  style={{ flex: 2 }}
                  label="Cancel"
                  tone="secondary"
                  onPress={() => {
                    setWriting(false);
                    setNoteProblem(undefined);
                  }}
                />
                <Button
                  style={{ flex: 3 }}
                  label="Save note"
                  busy={busy}
                  onPress={addNote}
                />
              </View>
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Head
        name={customer.name}
        title={customer.name}
        subtitle={customer.anonymised ? undefined : localPhone(customer.phone)}
        badge={
          customer.anonymised
            ? { text: "Asked to be forgotten", tone: "bad" }
            : undefined
        }
        acts={
          customer.anonymised
            ? []
            : [
                {
                  icon: Phone,
                  label: "Call",
                  onPress: () => {
                    Linking.openURL(`tel:${customer.phone}`).catch(
                      () => undefined,
                    );
                  },
                },
                {
                  icon: MessageCircle,
                  label: "Text",
                  onPress: () => {
                    Linking.openURL(`sms:${customer.phone}`).catch(
                      () => undefined,
                    );
                  },
                },
                { icon: HandCoins, label: "Credit", onPress: credit },
                ...(writes
                  ? [
                      {
                        icon: Pencil,
                        label: "Edit",
                        onPress: () => {
                          setName(customer.name);
                          setPhone(localPhone(customer.phone));
                          setProblems({});
                          setFailure(undefined);
                          setEditing(true);
                        },
                      },
                    ]
                  : []),
              ]
        }
      />
      <Figures
        items={[
          { label: "Spent", value: cedis(customer.spent) },
          {
            label: customer.sales === 1 ? "Sale" : "Sales",
            value: String(customer.sales),
          },
          {
            label: "Owes",
            tone: owes ? "wait" : "plain",
            value: owes ? cedis(customer.balance) : "Nothing",
          },
        ]}
      />

      <Heading>What they bought</Heading>
      {customer.purchases.length === 0 ? (
        <Empty text="Nothing yet." />
      ) : (
        <Group>
          {customer.purchases.map((sale) => (
            <Row
              key={sale.id}
              icon={ReceiptText}
              title={when(sale.occurredAt)}
              detail={`Sale ${sale.number}`}
              end={cedis(sale.total)}
              {...(sale.status === "COMPLETED"
                ? {}
                : {
                    endNote: sale.status.toLowerCase().replaceAll("_", " "),
                    endTone: "wait" as const,
                  })}
              onPress={() => {
                router.push(`/sale/${sale.id}`);
              }}
            />
          ))}
        </Group>
      )}
      {customer.sales > customer.purchases.length ? (
        <Body muted>Latest 20. The rest are on the web.</Body>
      ) : null}

      {customer.anonymised ? null : (
        <>
          <Heading
            {...(writes && !writing
              ? {
                  act: {
                    label: "Add a note",
                    onPress: () => {
                      setWriting(true);
                    },
                  },
                }
              : {})}
          >
            Notes
          </Heading>
          {writing ? (
            <Field
              hideLabel
              placeholder="Likes to pay at the end of the month"
              label="Note"
              value={note}
              onChangeText={(text) => {
                setNote(text);
                setNoteProblem(undefined);
              }}
              error={noteProblem}
              multiline
              autoFocus
              maxLength={500}
            />
          ) : customer.notes.length === 0 ? (
            <Body muted>No notes yet.</Body>
          ) : null}
          {customer.notes.map((one) => (
            <Said
              key={one.id}
              about={`${when(one.at)}${one.by ? `, ${one.by}` : ""}`}
            >
              {one.text}
            </Said>
          ))}

          <Heading>About</Heading>
          <Facts
            rows={[
              ["Customer since", formatDate(new Date(customer.createdAt))],
              [
                "Offers by text",
                `${consentWord(customer.consent)}${
                  customer.consent.at
                    ? `, ${formatDate(new Date(customer.consent.at))}`
                    : ""
                }`,
              ],
              ["Recorded by", customer.consent.by],
            ]}
          />
          {writes ? (
            <Group>
              {customer.consent.state !== "GRANTED" ? (
                <Row
                  icon={MessageSquare}
                  title="They agreed to offers"
                  onPress={() => {
                    void sayAbout(true);
                  }}
                />
              ) : null}
              {customer.consent.state !== "WITHDRAWN" ? (
                <Row
                  danger
                  icon={Ban}
                  title="Stop their offers"
                  onPress={() => {
                    void sayAbout(false);
                  }}
                />
              ) : null}
            </Group>
          ) : null}
        </>
      )}
    </Screen>
  );
}
