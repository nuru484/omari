import {
  ageWord,
  can,
  CONSENT_WORDING,
  type CreditBookRow,
  type CustomerRow,
  type CustomerView,
  localPhone,
  Money,
} from "@omari/core";

import { router } from "expo-router";
import * as Linking from "expo-linking";
import { Fragment, useEffect, useState } from "react";
import { View } from "react-native";
import { ZodError } from "zod";

import { failureText } from "../../lib/auth-form";
import { addCustomer, searchCustomers } from "../../lib/customers";
import {
  local,
  localChanged,
  manage,
  sync,
  useShop,
  useSync,
} from "../../lib/runtime";
import { Agree } from "../../ui/apply";
import {
  Banner,
  Button,
  Empty,
  Field,
  Group,
  ListTitle,
  Loading,
  PersonRow,
  Row,
  Pills,
  Screen,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { remindAll } from "../../ui/remind";
import { space } from "../../ui/theme";
import { toast } from "../../ui/toast";

const open = (id: string) => {
  router.push(`/manage/customer?id=${id}`);
};

/** People under the letter their name begins with, one card a letter. */
function People({
  onOpen,
  people,
}: {
  onOpen: (id: string) => void;
  people: readonly { id: string; name: string; phone: string }[];
}) {
  const letters = new Map<string, typeof people>();
  // Someone kept by their number alone comes after everyone with a name.
  const nameless = (name: string) => !/^\p{L}/u.test(name.trim());
  for (const one of [...people].sort(
    (a, b) =>
      Number(nameless(a.name)) - Number(nameless(b.name)) ||
      a.name.localeCompare(b.name),
  )) {
    const letter = nameless(one.name)
      ? "#"
      : one.name.trim().charAt(0).toUpperCase();
    letters.set(letter, [...(letters.get(letter) ?? []), one]);
  }
  return [...letters].map(([letter, held]) => (
    <Fragment key={letter}>
      <ListTitle>{letter}</ListTitle>
      <Group>
        {held.map((one) => (
          <PersonRow
            key={one.id}
            name={one.name}
            phone={letter === "#" ? "No name" : localPhone(one.phone)}
            onPress={() => {
              onOpen(one.id);
            }}
            onCall={() => {
              Linking.openURL(`tel:${one.phone}`).catch(() => undefined);
            }}
          />
        ))}
      </Group>
    </Fragment>
  ));
}

/**
 * UI-SPEC 4.3: the business's customers on this phone, found by name or
 * number, and a way to add one. All of it works with no network: a
 * customer added offline is sent when the phone next syncs, and is the same
 * customer if another phone added them first.
 *
 * Who owes is the server's to say, the largest debt first with how long
 * it has been owing, so that list needs the network (UI-SPEC 4.7 items
 * 189 and 197).
 */
export default function Customers() {
  const state = useSync();
  const [text, setText] = useState("");
  const [found, setFound] = useState<CustomerView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [problems, setProblems] = useState<{ name?: string; phone?: string }>(
    {},
  );
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Read again after each add and each sync, which may bring more.
  const [version, setVersion] = useState(0);
  const business = useBusiness();
  const shop = useShop();
  const [agreed, setAgreed] = useState(false);
  const [show, setShow] = useState<"all" | "messages" | "owing">("all");
  const agreeing = useRemote(
    async () =>
      show === "messages" && business
        ? (await manage.agreeing(business.businessId)).customers
        : ([] as CustomerRow[]),
    `${business?.businessId ?? ""}|${show}|messages`,
  );
  const owing = useRemote(
    async () =>
      show === "owing" && business
        ? (await manage.creditBook(business.businessId)).customers
        : ([] as CreditBookRow[]),
    `${business?.businessId ?? ""}|${show}`,
  );

  useEffect(() => {
    let current = true;
    void local((db) => searchCustomers(db, text)).then((rows) => {
      if (current) setFound(rows);
    });
    return () => {
      current = false;
    };
  }, [text, version, state.running]);

  const stopAdding = () => {
    setAdding(false);
    setProblems({});
    setFailure(undefined);
  };
  const save = () => {
    setBusy(true);
    setFailure(undefined);
    local((db) => addCustomer(db, { agreed, name, phone }))
      .then(
        (customer) => {
          setProblems({});
          setName("");
          setPhone("");
          setAgreed(false);
          setAdding(false);
          setVersion((n) => n + 1);
          toast(`${customer.name} added.`);
          localChanged();
          void sync();
        },
        (error: unknown) => {
          if (!(error instanceof ZodError)) {
            setFailure(failureText(error));
            return;
          }
          const about = (field: string) =>
            error.issues.some((issue) => issue.path[0] === field);
          setProblems({
            ...(about("name") ? { name: "Enter their name." } : {}),
            ...(about("phone")
              ? { phone: "Enter a Ghana number, such as 024 123 4567." }
              : {}),
          });
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title={adding ? "New customer" : "Customers"}
      onBack={() => {
        if (adding) stopAdding();
        else router.back();
      }}
      onRefresh={sync}
      {...(adding
        ? {
            footer: (
              <View style={{ flexDirection: "row", gap: space.md }}>
                <Button
                  style={{ flex: 2 }}
                  label="Cancel"
                  tone="secondary"
                  onPress={stopAdding}
                />
                <Button
                  style={{ flex: 3 }}
                  label="Save"
                  busy={busy}
                  onPress={save}
                />
              </View>
            ),
          }
        : {
            footer: (
              <Button
                label="Add a customer"
                onPress={() => {
                  setAdding(true);
                }}
              />
            ),
          })}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {adding ? (
        <>
          <Field
            placeholder="Abena Boateng"
            label="Name"
            value={name}
            onChangeText={setName}
            error={problems.name}
            autoCapitalize="words"
            maxLength={120}
          />
          <Field
            placeholder="020 765 4321"
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            error={problems.phone}
            keyboardType="phone-pad"
            maxLength={16}
          />
          <Agree
            label="Text them offers and news"
            help={`Tick only if they said yes to this: "${CONSENT_WORDING.text(shop?.business ?? "this shop")}"`}
            checked={agreed}
            onChange={setAgreed}
          />
        </>
      ) : (
        <>
          <Field
            hideLabel
            placeholder="Name or number"
            label="Name or number"
            value={text}
            onChangeText={(typed) => {
              setText(typed);
              setShow("all");
            }}
            autoCorrect={false}
            maxLength={60}
          />
          <Pills
            value={show}
            onChange={(next) => {
              setShow(next);
              setText("");
            }}
            options={[
              { label: "Everyone", value: "all" },
              { label: "Owes you", value: "owing" },
              { label: "Gets offers", value: "messages" },
            ]}
          />
          {show === "owing" ? (
            owing.problem ? (
              <LoadProblem
                text={owing.problem}
                onRetry={() => void owing.reload()}
              />
            ) : owing.data === null ? (
              <Loading label="Finding who owes" />
            ) : owing.data.length === 0 ? (
              <Empty text="Nobody owes you." />
            ) : (
              <>
                {business?.status === "APPROVED" &&
                can(business.role, "credit.collect") ? (
                  <Button
                    label="Remind everyone who owes"
                    tone="secondary"
                    onPress={() => {
                      setFailure(undefined);
                      remindAll(business.businessId).then(
                        (said) => {
                          if (said) toast(said);
                        },
                        (error: unknown) => {
                          setFailure(failureText(error));
                        },
                      );
                    }}
                  />
                ) : null}
                <Group>
                  {owing.data.map((customer) => (
                    <Row
                      key={customer.id}
                      dot
                      title={customer.name}
                      detail={localPhone(customer.phone)}
                      end={Money.format(Money.fromWire(customer.balance))}
                      endNote={ageWord(customer.owingSince, new Date())}
                      onPress={() => {
                        open(customer.id);
                      }}
                    />
                  ))}
                </Group>
              </>
            )
          ) : show === "messages" ? (
            agreeing.problem ? (
              <LoadProblem
                text={agreeing.problem}
                onRetry={() => void agreeing.reload()}
              />
            ) : agreeing.data === null ? (
              <Loading label="Finding who agreed" />
            ) : agreeing.data.length === 0 ? (
              <Empty text="Nobody has agreed to offers yet." />
            ) : (
              <People people={agreeing.data} onOpen={open} />
            )
          ) : null}
          {show !== "all" || found === null ? null : found.length === 0 ? (
            <Empty
              text={text.trim() ? "No customer matches." : "No customers yet."}
            />
          ) : (
            <People people={found} onOpen={open} />
          )}
        </>
      )}
    </Screen>
  );
}
