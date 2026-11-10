import "../lib/polyfill";

import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { placeFor } from "../lib/onboarding";
import {
  boot,
  refreshMemberships,
  session,
  startSyncTriggers,
  useMemberships,
  useMembershipsUnknown,
  usePerson,
} from "../lib/runtime";
import { ConfirmHost } from "../ui/confirm";
import { Banner, Body, Button, Loading, Screen } from "../ui/kit";
import { FONTS } from "../ui/text";
import { color } from "../ui/theme";
import { ToastHost } from "../ui/toast";

type Gate = "booting" | "ready" | { error: string };

// Three sets of screens, and a person sees one of them: the way in for
// anyone signed out, the application until a business of theirs is approved
// (design 7.2), and the counter after. A screen that stops being allowed is
// left at once, so signing in, approval and signing out each move the app
// by themselves.
const SIGNED_OUT = ["welcome", "sign-up", "sign-in", "reset-password"];
const APPLYING = [
  "apply/index",
  "apply/details",
  "apply/branch",
  "apply/ghana-card",
  "apply/selfie",
  "apply/documents",
  "apply/wallet",
];
const APPROVED = ["index", "sell", "sales", "pay/[id]", "update"];

export default function RootLayout() {
  const [gate, setGate] = useState<Gate>("booting");
  // Local files. If they cannot load, the app carries on in the system font.
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const signedIn = usePerson() !== null;
  const memberships = useMemberships();
  const unknown = useMembershipsUnknown();
  const place = memberships ? placeFor(memberships).place : null;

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
        ) : gate !== "ready" ? (
          <Screen title="Omari could not start">
            <Banner tone="danger" text={gate.error} />
          </Screen>
        ) : signedIn && place === null ? (
          // Signed in, and neither the server nor this phone's memory has
          // said yet which business the person works for.
          unknown ? (
            <Screen title="Omari">
              <Banner
                tone="offline"
                text="No internet. Connect once so Omari can open your business."
              />
              <Button
                label="Try again"
                onPress={() => {
                  void refreshMemberships();
                }}
              />
              <Button
                label="Sign out"
                tone="text"
                onPress={() => {
                  void session.signOut();
                }}
              />
              <Body muted>
                After the first time, Omari opens without internet.
              </Body>
            </Screen>
          ) : (
            <Loading label="Opening your business" />
          )
        ) : (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: color.bg },
            }}
          >
            <Stack.Protected guard={!signedIn}>
              {SIGNED_OUT.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={signedIn && place === "APPLY"}>
              {APPLYING.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={signedIn && place === "HOME"}>
              {APPROVED.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
          </Stack>
        )}
        <ToastHost />
        <ConfirmHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
