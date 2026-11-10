import { router } from "expo-router";
import { View } from "react-native";

import { Body, Button, Screen } from "../ui/kit";
import { space } from "../ui/theme";

/** UI-SPEC 4.1 item 6: what Omari does in three short lines, then the two ways in. */
export default function Welcome() {
  return (
    <Screen
      title="Omari"
      footer={
        <View style={{ gap: space.sm }}>
          <Button
            label="Create account"
            onPress={() => {
              router.push("/sign-up");
            }}
          />
          <Button
            label="Sign in"
            tone="secondary"
            onPress={() => {
              router.push("/sign-in");
            }}
          />
        </View>
      }
    >
      <Body>Take mobile money and cash, and see every sale in one place.</Body>
      <Body>Know what is in stock before it runs out.</Body>
      <Body>Keep selling when the network is down.</Body>
    </Screen>
  );
}
