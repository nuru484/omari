import {
  ageWord,
  can,
  CONSENT_WORDING,
  type CreditBookRow,
  type CustomerRow,
  type CustomerView,
} from "@omari/core";

import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ZodError } from "zod";

import { failureText } from "../../lib/auth-form";
import { owesLine } from "../../lib/credit";
import {
  addCustomer,
  customerLine,
  searchCustomers,
} from "../../lib/customers";
import {
  local,
  localChanged,
  manage,
  sync,
  useShop,
  useSync,
} from "../../lib/runtime";
import { Agree, Choice } from "../../ui/apply";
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
import { remindAll } from "../../ui/remind";
import { toast } from "../../ui/toast";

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
            help="One customer a number. It works with no internet."
            keyboardType="phone-pad"
            maxLength={16}
          />
          <Body muted>
            Tick this only if you read or showed these words to the customer and
            they said yes. Left unticked, they get no offers.
          </Body>
          <Agree
            label={`The customer agreed: "${CONSENT_WORDING.text(shop?.business ?? "this shop")}"`}
            checked={agreed}
            onChange={setAgreed}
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
          <Choice
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { label: "Everyone", value: "all" },
              { label: "Who owes", value: "owing" },
              { label: "Agreed to messages", value: "messages" },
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
              <Body muted>Nobody owes anything.</Body>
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
                {owing.data.map((customer) => (
                  <Row
                    key={customer.id}
                    title={customerLine(customer)}
                    detail={[
                      owesLine(customer.balance),
                      ageWord(customer.owingSince, new Date()),
                    ]
                      .filter(Boolean)
                      .join(". ")}
                    onPress={() => {
                      router.push(`/manage/customer?id=${customer.id}`);
                    }}
                  />
                ))}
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
              <Body muted>
                Nobody has agreed to messages yet. A customer agrees on the
                payment page, or tells your staff.
              </Body>
            ) : (
              agreeing.data.map((customer) => (
                <Row
                  key={customer.id}
                  title={customerLine(customer)}
                  detail="Agreed to messages"
                  onPress={() => {
                    router.push(`/manage/customer?id=${customer.id}`);
                  }}
                />
              ))
            )
          ) : (
            <Field
              placeholder="Name or phone number"
              label="Name or number"
              value={text}
              onChangeText={setText}
              autoCorrect={false}
              maxLength={60}
            />
          )}
          {show !== "all" || found === null ? null : found.length === 0 ? (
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
                detail="What they owe, what they bought, and notes"
                onPress={() => {
                  router.push(`/manage/customer?id=${customer.id}`);
                }}
              />
            ))
          )}
        </>
      )}
    </Screen>
  );
}
