import {
  type Audience,
  CAMPAIGN_FIELDS,
  CAMPAIGN_TEXT_MAX,
  type CampaignPreview,
  newId,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";

import { failureText } from "../../lib/auth-form";
import { catalogue, manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";

const count = (n: number | string) =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

type Kind = "ALL" | "BOUGHT" | "BRANCH" | "NOT_BOUGHT" | "PRODUCT";
type Step = "audience" | "review" | "write";

/**
 * UI-SPEC 4.7 items 199 to 201: a new message in three steps. What it
 * says, with its fields and its fixed stop link; who it is for, with how
 * many that is; and the review, with the credits, the sender and when,
 * before it is sent. Online only.
 *
 * ponytail: it starts now, or at 8 in the morning. A day and time is
 * chosen on the web until the phone has a date and time control.
 */
export default function NewMessage() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  // One id for this screen: sent twice, it is one message.
  const [campaignId] = useState(newId);
  const [step, setStep] = useState<Step>("write");
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("ALL");
  const [branchId, setBranchId] = useState<null | string>(null);
  const [productId, setProductId] = useState<null | string>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [days, setDays] = useState("30");
  const [preview, setPreview] = useState<CampaignPreview | null>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const branches = useRemote(() => manage.branches(id), id);
  const products = useRemote(
    () =>
      kind === "PRODUCT"
        ? catalogue.products(id, {
            status: "ACTIVE",
            ...(search ? { search } : {}),
          })
        : Promise.resolve(null),
    `${id}|${kind}|${search}`,
  );

  const dayCount = /^[0-9]{1,3}$/.test(days.trim()) ? Number(days.trim()) : 0;
  const audience: Audience | null =
    kind === "ALL"
      ? { kind: "ALL" }
      : kind === "BRANCH"
        ? branchId
          ? { branchId, kind: "BRANCH" }
          : null
        : kind === "PRODUCT"
          ? productId
            ? { kind: "PRODUCT", productId }
            : null
          : dayCount >= 1 && dayCount <= 365
            ? {
                bought: kind === "BOUGHT",
                days: dayCount,
                kind: "LAST_PURCHASE",
              }
            : null;

  /** Asks what the message comes to, and moves on once it is known. */
  const look = (to: Step) => {
    if (!audience) {
      setFailure(
        kind === "BRANCH"
          ? "Choose the branch."
          : kind === "PRODUCT"
            ? "Choose the product."
            : "Enter a number of days, from 1 to 365.",
      );
      return;
    }
    setBusy(true);
    setFailure(undefined);
    manage
      .previewCampaign(id, { audience, text: text.trim() })
      .then(
        (view) => {
          setPreview(view);
          setStep(to);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const send = () => {
    if (!audience) return;
    setBusy(true);
    setFailure(undefined);
    manage
      .startCampaign(id, {
        audience,
        id: campaignId,
        sendAt: null,
        text: text.trim(),
      })
      .then(
        (view) => {
          router.replace(`/manage/message?id=${view.id}`);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const back = () => {
    setFailure(undefined);
    if (step === "write") router.back();
    else setStep(step === "review" ? "audience" : "write");
  };

  if (step === "write")
    return (
      <Screen
        title="New message"
        subtitle="Step 1 of 3: what it says"
        onBack={back}
        footer={
          <Button
            label="Next: who it is for"
            onPress={() => {
              if (text.trim()) setStep("audience");
              else setFailure("Write the message first.");
            }}
          />
        }
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="Fresh bread is ready at the shop today. Come and get some."
          label="Message"
          value={text}
          onChangeText={setText}
          multiline
          numberOfLines={5}
          maxLength={CAMPAIGN_TEXT_MAX}
          help={`${count(text.length)} of ${count(CAMPAIGN_TEXT_MAX)} characters.`}
        />
        {CAMPAIGN_FIELDS.map((item) => (
          <Button
            key={item.field}
            label={`Add ${item.means.toLowerCase()}`}
            tone="secondary"
            onPress={() => {
              // At the end: the phone does not say where the cursor is.
              const next = `${text}${text && !text.endsWith(" ") ? " " : ""}${item.field}`;
              if (next.length <= CAMPAIGN_TEXT_MAX) setText(next);
            }}
          />
        ))}
        <Body muted>
          Every message ends with a link the customer can press to stop your
          messages. It is added for you and cannot be taken out.
        </Body>
      </Screen>
    );

  if (step === "audience")
    return (
      <Screen
        title="New message"
        subtitle="Step 2 of 3: who it is for"
        onBack={back}
        footer={
          <Button
            label="Next: review"
            busy={busy}
            onPress={() => {
              look("review");
            }}
          />
        }
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Body muted>
          Only customers who agreed to messages are ever counted, whatever you
          choose.
        </Body>
        <Choice
          label="Customers"
          value={kind}
          onChange={(chosen) => {
            setKind(chosen);
            setPreview(null);
            setFailure(undefined);
          }}
          options={[
            { label: "Everyone who agreed to messages", value: "ALL" },
            { label: "Those who bought at a branch", value: "BRANCH" },
            { label: "Those who bought a product", value: "PRODUCT" },
            { label: "Those who bought lately", value: "BOUGHT" },
            { label: "Those who have not bought lately", value: "NOT_BOUGHT" },
          ]}
        />
        {kind === "BRANCH" ? (
          branches.data ? (
            <Choice
              label="Branch"
              value={branchId}
              onChange={setBranchId}
              options={branches.data.map((branch) => ({
                label: branch.name,
                value: branch.id,
              }))}
            />
          ) : (
            <Loading label="Finding your branches" />
          )
        ) : null}
        {kind === "PRODUCT" ? (
          <>
            <Field
              placeholder="Name or barcode"
              label="Find the product"
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={() => {
                setSearch(typed.trim());
                setProductId(null);
              }}
              returnKeyType="search"
              autoCorrect={false}
              maxLength={120}
              help="Type part of its name and press search."
            />
            {products.data ? (
              products.data.products.length === 0 ? (
                <Body muted>No product matches.</Body>
              ) : (
                <Choice
                  label="Product"
                  value={productId}
                  onChange={setProductId}
                  options={products.data.products.slice(0, 8).map((row) => ({
                    label: row.name,
                    value: row.id,
                  }))}
                />
              )
            ) : (
              <Loading label="Finding products" />
            )}
          </>
        ) : null}
        {kind === "BOUGHT" || kind === "NOT_BOUGHT" ? (
          <Field
            placeholder="30"
            label="In the last days"
            value={days}
            onChangeText={setDays}
            keyboardType="number-pad"
            maxLength={3}
          />
        ) : null}
        <Button
          label="Count them"
          tone="secondary"
          busy={busy}
          onPress={() => {
            look("audience");
          }}
        />
        {preview ? (
          <MoneyLine
            total
            label="Customers this goes to"
            amount={count(preview.recipients)}
          />
        ) : null}
      </Screen>
    );

  const blocked =
    !preview ||
    preview.recipients === 0 ||
    preview.short !== "0" ||
    preview.overLimit ||
    preview.paused !== null;
  return (
    <Screen
      title="New message"
      subtitle="Step 3 of 3: review and send"
      onBack={back}
      footer={
        <Button
          label={
            preview && !blocked
              ? `Send to ${count(preview.recipients)}`
              : "Send"
          }
          busy={busy}
          {...(blocked
            ? { disabledReason: "This message cannot be sent as it stands." }
            : {})}
          onPress={send}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {preview ? (
        <>
          {preview.paused !== null ? (
            <Banner
              tone="danger"
              text={`Omari has stopped your messages. ${preview.paused || "Contact Omari to find out why."}`}
            />
          ) : preview.recipients === 0 ? (
            <Banner
              tone="warning"
              text="Nobody in this group has agreed to messages, so there is nobody to send to."
            />
          ) : preview.overLimit ? (
            <Banner
              tone="danger"
              text="This is more people than you can message in a day. Choose a smaller group, or send the rest tomorrow."
            />
          ) : preview.short !== "0" ? (
            <Banner
              tone="danger"
              text={`You are ${count(preview.short)} credits short.${
                Platform.OS === "ios"
                  ? ""
                  : " Credits are bought in Omari on the web."
              }`}
            />
          ) : null}
          <MoneyLine label="Goes to" amount={count(preview.recipients)} />
          <MoneyLine label="Credits it uses" amount={count(preview.credits)} />
          <MoneyLine
            label="Credits you have"
            amount={count(preview.available)}
          />
          <MoneyLine label="Comes from" amount={preview.sender} />
          <MoneyLine
            label="Starts"
            amount={
              new Date(preview.startsAt) > new Date()
                ? "8 in the morning"
                : "Now"
            }
          />
          <Body muted>
            Messages only go out between 8 in the morning and 8 at night.
          </Body>
          {preview.example ? (
            <>
              <SectionTitle>As the first customer gets it</SectionTitle>
              <Body>{preview.example}</Body>
            </>
          ) : null}
        </>
      ) : (
        <Loading label="Counting" />
      )}
    </Screen>
  );
}
