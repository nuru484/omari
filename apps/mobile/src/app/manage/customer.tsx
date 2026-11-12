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
import { useCallback, useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { owesLine } from "../../lib/credit";
import { formatDate, formatTime } from "../../lib/format";
import { manage, sync, useShop } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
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
        <Body muted>
          A customer added on this phone a moment ago shows here once the phone
          has synced.
        </Body>
      </Screen>
    );
  if (customer === null) return <Loading label="Opening the customer" />;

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
          help="One customer a number. Their sales and what they owe stay with them."
          keyboardType="phone-pad"
          maxLength={16}
        />
      </Screen>
    );

  return (
    <Screen
      title={customer.name}
      {...(customer.anonymised ? {} : { subtitle: localPhone(customer.phone) })}
      onBack={back}
      onRefresh={reload}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {customer.anonymised ? (
        <Banner
          tone="warning"
          text="This customer asked to be forgotten. Their name, number and notes are gone; their sales and credit book are kept under no name."
        />
      ) : null}
      <Body>{owesLine(customer.balance)}</Body>
      <Body muted>
        {`${
          customer.sales === 0
            ? "No completed sales yet"
            : `${String(customer.sales)} ${customer.sales === 1 ? "sale" : "sales"}, ${cedis(customer.spent)} in all`
        }. A customer since ${formatDate(new Date(customer.createdAt))}.`}
      </Body>
      {customer.anonymised ? null : (
        <>
          <Row
            title="What they owe"
            detail="Their credit, and a link to pay it"
            onPress={() => {
              router.push(`/manage/customer-credit?id=${customer.id}`);
            }}
          />
          {writes ? (
            <Row
              title="Change name or number"
              detail="Put their details right"
              onPress={() => {
                setName(customer.name);
                setPhone(localPhone(customer.phone));
                setProblems({});
                setFailure(undefined);
                setEditing(true);
              }}
            />
          ) : null}
        </>
      )}

      <SectionTitle>What they bought</SectionTitle>
      {customer.purchases.length === 0 ? (
        <Body muted>Nothing yet at the branches you work at.</Body>
      ) : (
        customer.purchases.map((sale) => (
          <Body key={sale.id}>
            {`${sale.number}, ${when(sale.occurredAt)}: ${cedis(sale.total)}${
              sale.status === "COMPLETED"
                ? ""
                : `, ${sale.status.toLowerCase().replaceAll("_", " ")}`
            }`}
          </Body>
        ))
      )}
      {customer.sales > customer.purchases.length ? (
        <Body muted>The latest 20. The rest are in Omari on the web.</Body>
      ) : null}

      {customer.anonymised ? null : (
        <>
          <SectionTitle>Messages</SectionTitle>
          <Body>
            {`${consentWord(customer.consent)}${
              customer.consent.at
                ? `, ${formatDate(new Date(customer.consent.at))}`
                : ""
            }${customer.consent.by ? `, by ${customer.consent.by}` : ""}.`}
          </Body>
          <Body muted>
            Offers go only to customers who agreed. Receipts and reminders of
            what is owed go to anyone.
          </Body>
          {writes && customer.consent.state !== "GRANTED" ? (
            <Button
              label="Record that they agreed"
              tone="secondary"
              busy={busy}
              onPress={() => {
                void sayAbout(true);
              }}
            />
          ) : null}
          {writes && customer.consent.state !== "WITHDRAWN" ? (
            <Button
              label="They asked to stop"
              tone="text"
              onPress={() => {
                void sayAbout(false);
              }}
            />
          ) : null}
          <SectionTitle>Notes</SectionTitle>
          {customer.notes.length === 0 ? (
            <Body muted>No notes yet.</Body>
          ) : (
            customer.notes.map((one) => (
              <Body key={one.id}>
                {`${one.text} (${when(one.at)}${one.by ? `, ${one.by}` : ""})`}
              </Body>
            ))
          )}
          {writes ? (
            <>
              <Field
                placeholder="Likes to pay at the end of the month"
                label="Add a note"
                value={note}
                onChangeText={(text) => {
                  setNote(text);
                  setNoteProblem(undefined);
                }}
                error={noteProblem}
                multiline
                maxLength={500}
              />
              <Button
                label="Save the note"
                tone="secondary"
                busy={busy}
                onPress={addNote}
              />
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}
