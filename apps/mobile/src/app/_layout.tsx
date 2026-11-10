import "../lib/polyfill";

import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { boot, startSyncTriggers } from "../lib/runtime";
import { ConfirmHost } from "../ui/confirm";
import { Banner, Loading, Screen } from "../ui/kit";
import { FONTS } from "../ui/text";
import { color } from "../ui/theme";
import { ToastHost } from "../ui/toast";

type Gate = "booting" | "ready" | { error: string };

export default function RootLayout() {
  const [gate, setGate] = useState<Gate>("booting");
  // Local files. If they cannot load, the app carries on in the system font.
  const [fontsLoaded, fontError] = useFonts(FONTS);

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
          />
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
