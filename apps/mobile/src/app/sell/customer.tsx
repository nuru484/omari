import { type CustomerView, localPhone } from "@omari/core";

import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ZodError } from "zod";

import { addCustomer, searchCustomers } from "../../lib/customers";
import { changeDraft, local, sync } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Field,
  Row,
  Screen,
  SectionTitle,
  Group,
} from "../../ui/kit";

/**
 * UI-SPEC 4.3 items 92 and 93: who the sale is for. Walk-in, one the phone
 * holds, or someone new, added here with no network.
 */
export default function ChooseCustomer() {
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

  useEffect(() => {
    let current = true;
    void local((db) => searchCustomers(db, text)).then((rows) => {
      if (current) setFound(rows);
    });
    return () => {
      current = false;
    };
  }, [text]);

  const choose = (customerId: null | string) => {
    void changeDraft((draft) => ({ ...draft, customerId })).then(() => {
      router.back();
    });
  };
  const save = () => {
    setBusy(true);
    setFailure(undefined);
    local((db) => addCustomer(db, { name, phone }))
      .then(
        (customer) => {
          void sync();
          choose(customer.id);
        },
        (error: unknown) => {
          if (!(error instanceof ZodError)) {
            setFailure("Could not add the customer. Try again.");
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
      title="Customer"
      onBack={() => {
        router.back();
      }}
      {...(adding
        ? {
            footer: (
              <Button label="Save and choose them" busy={busy} onPress={save} />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {adding ? (
        <>
          <SectionTitle>New customer</SectionTitle>
          <Field
            placeholder="Ama Owusu"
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
            onChangeText={setPhone}
            error={problems.phone}
            keyboardType="phone-pad"
            maxLength={16}
          />
          <Button
            label="Cancel"
            tone="text"
            onPress={() => {
              setAdding(false);
              setProblems({});
            }}
          />
        </>
      ) : (
        <>
          <Row
            title="Walk-in"
            onPress={() => {
              choose(null);
            }}
          />
          <Field
            placeholder="Name or phone number"
            label="Name or number"
            hideLabel
            value={text}
            onChangeText={setText}
            autoCorrect={false}
            maxLength={60}
          />
          {found === null ? null : found.length === 0 ? (
            <Body muted>
              {text.trim() ? "No customer matches." : "No customers yet."}
            </Body>
          ) : (
            <Group>
              {found.map((customer) => (
                <Row
                  key={customer.id}
                  dot
                  title={customer.name}
                  detail={localPhone(customer.phone)}
                  onPress={() => {
                    choose(customer.id);
                  }}
                />
              ))}
            </Group>
          )}
          <Button
            label="Add a customer"
            tone="secondary"
            onPress={() => {
              setAdding(true);
            }}
          />
        </>
      )}
    </Screen>
  );
}
