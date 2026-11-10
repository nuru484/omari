import "../lib/polyfill";

import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { boot, startSyncTriggers, usePerson } from "../lib/runtime";
import { ConfirmHost } from "../ui/confirm";
import { Banner, Loading, Screen } from "../ui/kit";
import { FONTS } from "../ui/text";
import { color } from "../ui/theme";
import { ToastHost } from "../ui/toast";

type Gate = "booting" | "ready" | { error: string };

// What a signed-in person may open, and what is shown to anyone else. A
// screen that stops being allowed is left at once: signing in opens Home,
// signing out opens Welcome.
const SIGNED_IN = ["index", "sell", "sales", "pay/[id]", "update"];
const SIGNED_OUT = ["welcome", "sign-up", "sign-in", "reset-password"];

export default function RootLayout() {
  const [gate, setGate] = useState<Gate>("booting");
  // Local files. If they cannot load, the app carries on in the system font.
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const signedIn = usePerson() !== null;

  useEffect(() => {
    let stop: (() => void) | undefined;
    boot().then(
      () => {
        stop = startSyncTriggers();
        setGate("ready");
      },
      (error: unknown) => {
        setGate({
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return () => stop?.();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        {!(fontsLoaded || fontError) || gate === "booting" ? (
          <Loading label="Opening Omari" />
        ) : gate === "ready" ? (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: color.bg },
            }}
          >
            <Stack.Protected guard={signedIn}>
              {SIGNED_IN.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              {SIGNED_OUT.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
          </Stack>
        ) : (
          <Screen title="Omari could not start">
            <Banner tone="danger" text={gate.error} />
          </Screen>
        )}
        <ToastHost />
        <ConfirmHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
