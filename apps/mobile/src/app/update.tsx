import * as Application from "expo-application";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { Platform } from "react-native";

import { APP_VERSION, useRelease } from "../lib/runtime";
import { Body, Button, MoneyLine, Screen } from "../ui/kit";
import { toast } from "../ui/toast";

// ponytail: Android opens the store by package id. The iPhone link needs the
// App Store id, which exists once the app is listed (build plan 9.3).
async function openStore() {
  const id = Application.applicationId ?? "";
  const opened =
    Platform.OS === "android" &&
    (await Linking.openURL(`market://details?id=${id}`).then(
      () => true,
      () => false,
    ));
  if (!opened) toast("Open your app store and update Omari.", "info");
}

/** UI-SPEC 4.0 item 3: explains, links to the store, and blocks nothing that still works. */
export default function UpdateRequired() {
  const release = useRelease();
  return (
    <Screen
      ground="grey"
      title="Update Omari"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Update Omari"
          onPress={() => {
            void openStore();
          }}
        />
      }
    >
      <Body>This version is too old to take mobile money.</Body>
      <Body>Cash and credit sales still work.</Body>
      <MoneyLine label="This phone has" amount={APP_VERSION} />
      {release.minimumAppVersion ? (
        <MoneyLine
          label="Omari needs at least"
          amount={release.minimumAppVersion}
        />
      ) : null}
    </Screen>
  );
}
