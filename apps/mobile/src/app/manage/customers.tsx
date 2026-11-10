import type { CustomerView } from "@omari/core";

import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ZodError } from "zod";

import { failureText } from "../../lib/auth-form";
import {
  addCustomer,
  customerLine,
  searchCustomers,
} from "../../lib/customers";
import { local, localChanged, sync, useSync } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Field,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { toast } from "../../ui/toast";

/**
 * UI-SPEC 4.3: the business's customers on this phone, found by name or
 * number, and a way to add one. All of it works with no network: a
 * customer added offline is sent when the phone next syncs, and is the same
 * customer if another phone added them first.
 *
 * ponytail: a customer opens to what they owe and their repayment link
 * (build plan 4.10); their purchases, notes and consent arrive with the
 * credit book (6.1).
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

  useEffect(() => {
    let current = true;
    void local((db) => searchCustomers(db, text)).then((rows) => {
      if (current) setFound(rows);
    });
    return () => {
      current = false;
    };
  }, [text, version, state.running]);

  const save = () => {
    setBusy(true);
    setFailure(undefined);
    local((db) => addCustomer(db, { name, phone }))
      .then(
        (customer) => {
          setProblems({});
          setName("");
          setPhone("");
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
      title="Customers"
      onBack={() => {
        router.back();
      }}
      onRefresh={sync}
      {...(adding
        ? {
            footer: <Button label="Save customer" busy={busy} onPress={save} />,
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
          <SectionTitle>New customer</SectionTitle>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            error={problems.name}
            autoCapitalize="words"
            maxLength={120}
          />
          <Field
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            error={problems.phone}
            help="One customer a number. It works with no internet."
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
          <Field
            label="Name or number"
            value={text}
            onChangeText={setText}
            autoCorrect={false}
            maxLength={60}
          />
          {found === null ? null : found.length === 0 ? (
            <Body muted>
              {text.trim()
                ? "No customer matches."
                : "No customers yet. Add the people who buy on credit."}
            </Body>
          ) : (
            found.map((customer) => (
              <Row
                key={customer.id}
                title={customerLine(customer)}
                detail="What they owe, and a link to pay it"
                onPress={() => {
                  router.push(`/manage/customer-credit?id=${customer.id}`);
                }}
              />
            ))
          )}
        </>
      )}
    </Screen>
  );
}
