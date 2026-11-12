import { zGhanaCard } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { onboarding, setApplication, useApplication } from "../../lib/runtime";
import { PhotoField, useSave } from "../../ui/apply";
import { Banner, Body, Button, Field, Screen } from "../../ui/kit";

/** UI-SPEC 4.1 item 16: the owner's card number, and a photo of each side. */
export default function GhanaCard() {
  const view = useApplication();
  const [number, setNumber] = useState("");
  const [problem, setProblem] = useState<string>();
  const { busy, failure, save } = useSave();
  if (!view) return null;
  const businessId = view.business.id;

  const saveNumber = () => {
    const parsed = zGhanaCard.safeParse(number);
    setProblem(
      parsed.success
        ? undefined
        : "That is not a Ghana Card number. Copy it from the front of your card: GHA, nine digits, then one digit.",
    );
    if (!parsed.success) return;
    void save(
      () => onboarding.saveGhanaCard(businessId, parsed.data),
      () => {
        setNumber("");
      },
    );
  };
  const photo =
    (kind: "GHANA_CARD_BACK" | "GHANA_CARD_FRONT") => async (file: Blob) => {
      setApplication(await onboarding.upload(businessId, kind, file));
    };

  return (
    <Screen
      title="Ghana Card"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Done"
          tone="secondary"
          onPress={() => {
            router.back();
          }}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Body>
        We check the owner&apos;s Ghana Card before a business can take
        payments. Only Omari&apos;s verification team can see it.
      </Body>
      {view.ghanaCard ? (
        <Body muted>{`Saved number: ${view.ghanaCard}`}</Body>
      ) : null}
      <Field
        label={view.ghanaCard ? "Change the card number" : "Card number"}
        value={number}
        onChangeText={setNumber}
        error={problem}
        placeholder="GHA-123456789-0"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={15}
        onSubmitEditing={saveNumber}
      />
      <Button
        label="Save number"
        tone="secondary"
        busy={busy}
        onPress={saveNumber}
      />
      <PhotoField
        label="Front of the card"
        help="Lay the card flat in good light. All four corners must show. A scanned PDF works too."
        pdf
        added={view.documents.includes("GHANA_CARD_FRONT")}
        onPhoto={photo("GHANA_CARD_FRONT")}
      />
      <PhotoField
        label="Back of the card"
        help="Turn the card over and take it the same way."
        pdf
        added={view.documents.includes("GHANA_CARD_BACK")}
        onPhoto={photo("GHANA_CARD_BACK")}
      />
    </Screen>
  );
}
