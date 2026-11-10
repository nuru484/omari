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
      <Body>
        We compare your face with the photo on your Ghana Card, so nobody else
        can open a business in your name.
      </Body>
      <PhotoField
        front
        label="A photo of your face"
        help="Face the light, take off your hat and glasses, and keep your whole face in the picture."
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
