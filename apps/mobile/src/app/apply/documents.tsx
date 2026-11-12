import { zTin } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { onboarding, setApplication, useApplication } from "../../lib/runtime";
import { PhotoField, useSave } from "../../ui/apply";
import { Banner, Body, Button, Field, Screen } from "../../ui/kit";

/**
 * UI-SPEC 4.1 item 18. A registered business shows its certificate and TIN;
 * one that is not registered shows where it trades.
 */
export default function BusinessDocuments() {
  const view = useApplication();
  const [tin, setTin] = useState(view?.business.tin ?? "");
  const [problem, setProblem] = useState<string>();
  const { busy, failure, save } = useSave();
  if (!view) return null;
  const businessId = view.business.id;
  const registered = view.business.registration === "REGISTERED";

  const saveTin = () => {
    const parsed = zTin.safeParse(tin);
    setProblem(
      parsed.success
        ? undefined
        : "That is not a TIN. Check it against your certificate: a business's looks like C0012345679, and a person's is their Ghana Card number.",
    );
    if (!parsed.success) return;
    void save(
      () => onboarding.saveTin(businessId, parsed.data),
      () => undefined,
    );
  };

  return (
    <Screen
      title="Business documents"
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
      {registered ? (
        <>
          <Field
            placeholder="C0012345679"
            label="TIN"
            value={tin}
            onChangeText={setTin}
            error={problem}
            help={
              view.business.tin
                ? `Saved: ${view.business.tin}`
                : "Your taxpayer identification number."
            }
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={15}
            onSubmitEditing={saveTin}
          />
          <Button
            label="Save TIN"
            tone="secondary"
            busy={busy}
            onPress={saveTin}
          />
          <PhotoField
            label="Registration certificate"
            help="The whole certificate, flat, with every word readable. A PDF of it works too."
            pdf
            added={view.documents.includes("CERTIFICATE")}
            onPhoto={async (file) => {
              setApplication(
                await onboarding.upload(businessId, "CERTIFICATE", file),
              );
            }}
          />
        </>
      ) : (
        <>
          <Body>
            Your business does not need to be registered. Show us where you sell
            from.
          </Body>
          <PhotoField
            label="Where you trade"
            help="Your shop, stall or table, with your goods in the picture."
            added={view.documents.includes("TRADING_PLACE")}
            onPhoto={async (file) => {
              setApplication(
                await onboarding.upload(businessId, "TRADING_PLACE", file),
              );
            }}
          />
        </>
      )}
    </Screen>
  );
}
