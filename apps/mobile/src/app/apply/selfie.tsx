import { router } from "expo-router";

import { onboarding, setApplication, useApplication } from "../../lib/runtime";
import { PhotoField } from "../../ui/apply";
import { Body, Button, Screen } from "../../ui/kit";

/** UI-SPEC 4.1 item 17: a photo of the owner, to match against the card. */
export default function Selfie() {
  const view = useApplication();
  if (!view) return null;
  return (
    <Screen
      title="Selfie"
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
      <Body>We compare it with your Ghana Card.</Body>
      <PhotoField
        front
        label="A photo of your face"
        help="Face the light, with no hat or glasses."
        added={view.documents.includes("SELFIE")}
        onPhoto={async (file) => {
          setApplication(
            await onboarding.upload(view.business.id, "SELFIE", file),
          );
        }}
      />
    </Screen>
  );
}
