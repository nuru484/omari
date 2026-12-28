import "../lib/polyfill";

import { useFonts } from "expo-font";
import { type Href, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { setupStep } from "../lib/manage";
import { placeFor } from "../lib/onboarding";
import {
  boot,
  refreshMemberships,
  session,
  startSyncTriggers,
  useDevice,
  useLocked,
  useMemberships,
  useMembershipsUnknown,
  usePerson,
} from "../lib/runtime";
import { ConfirmHost } from "../ui/confirm";
import { Banner, Button, Loading, Screen } from "../ui/kit";
import { useUpdateCheck } from "../ui/ota";
import { Unlock } from "../ui/pin";
import { FONTS } from "../ui/text";
import { color } from "../ui/theme";
import { ShareHost } from "../ui/share";
import { ToastHost } from "../ui/toast";

// What shows behind a screen as it slides. Appearance.setColorScheme is left
// alone: on Android 14 it draws the whole window a status bar too low.
void SystemUI.setBackgroundColorAsync(color.bg).catch(() => undefined);

type Gate = "booting" | "ready" | { error: string };

// Four sets of screens, and a person sees one of them: the way in for
// anyone signed out, the application until a business of theirs is approved
// (design 7.2), choosing a PIN and this phone's branch (design 7.3), and the counter after. A screen that stops being allowed is left at once, so
// signing in, approval and signing out each move the
// app by themselves.
const SIGNED_OUT = ["welcome", "sign-up", "sign-in", "reset-password"];
const APPLYING = [
  "apply/index",
  "apply/details",
  "apply/branch",
  "apply/ghana-card",
  "apply/selfie",
  "apply/documents",
  "apply/start",
];
// A person's own account: closing their business, deleting the account, and
// the terms they agree to.
const ACCOUNT = ["account", "legal"];
// Open to anyone signed in, whatever they are in the middle of.
const HELP = ["help", "support"];
const SETTING_UP = ["setup/index"];
const COUNTER = [
  // Home, Sales, Sell, Stock and More: the tabs along the bottom.
  "(tabs)",
  "sell/scan",
  "sell/basket",
  "sell/line",
  "sell/quick",
  "sell/customer",
  "sell/pay",
  "sell/done",
  "sale/[id]",
  "sale/return",
  "sale/attach",
  "shop-qr",
  "notifications",
  "branch",
  "profile",
  "sync",
  "pay/[id]",
  "update",
];
// Running the business; each page is offered only to a role that holds it.
const MANAGING = [
  "manage/products",
  "manage/product",
  "manage/product-edit",
  "manage/scan",
  "manage/customers",
  "manage/invoices",
  "manage/invoice",
  "manage/invoice-edit",
  "manage/customer-credit",
  "manage/sms-credits",
  "manage/expenses",
  "manage/reports",
  "manage/report",
  "manage/history",
  "manage/statement",
  "manage/messages",
  "manage/message",
  "manage/message-new",
  "manage/stock",
  "manage/stock-item",
  "manage/receive",
  "manage/expiry",
  "manage/stock-transfers",
  "manage/stock-transfer",
  "manage/stock-transfer-new",
  "manage/stocktakes",
  "manage/stocktake",
  "manage/stocktake-new",
  "manage/stocktake-count",
  "manage/customer",
  "manage/recipes",
  "manage/recipe",
  "manage/adjust",
  "manage/first-products",
  "manage/starter-products",
  "manage/staff",
  "manage/invite",
  "manage/member",
  "manage/branches",
  "manage/payouts",
  "manage/payout",
  "manage/issues",
  "manage/issue",
  "manage/branch",
  "manage/wallet",
  "manage/pin",
];

export default function RootLayout() {
  useUpdateCheck();
  const [gate, setGate] = useState<Gate>("booting");
  // Local files. If they cannot load, the app carries on in the system font.
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const signedIn = usePerson() !== null;
  const memberships = useMemberships();
  const unknown = useMembershipsUnknown();
  const device = useDevice();
  const locked = useLocked();
  const at = memberships ? placeFor(memberships) : null;
  const place = at?.place ?? null;
  const membership = memberships?.find(
    (candidate) => candidate.businessId === at?.businessId,
  );
  // Approved, and this phone's registration is known: is it ready to sell?
  const ready =
    place === "HOME" &&
    membership !== undefined &&
    device !== undefined &&
    setupStep(membership, device) === "READY";

  // Where a person belongs who asks for a screen their state does not
  // open, the app's own address included. Left to the router, a signed-out
  // person was shown whichever screen it happened to find first.
  const home: Href = !signedIn
    ? "/welcome"
    : place === "APPLY"
      ? "/apply"
      : ready
        ? "/"
        : "/setup";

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
        <StatusBar style="light" />
        {!(fontsLoaded || fontError) || gate === "booting" ? (
          <Loading kind="mark" label="Opening Omari" />
        ) : gate !== "ready" ? (
          <Screen title="Omari could not start">
            <Banner tone="danger" text={gate.error} />
          </Screen>
        ) : signedIn && place === null ? (
          // Signed in, and neither the server nor this phone's memory has
          // said yet which business the person works for.
          unknown ? (
            <Screen title="Omari" logo>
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
            </Screen>
          ) : (
            <Loading kind="mark" label="Opening your business" />
          )
        ) : signedIn && ready && locked ? (
          <Unlock />
        ) : (
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: color.bg },
              // A screen slides in from the side it will leave by, the
              // same on every phone.
              animation: "ios_from_right",
              animationDuration: 280,
            }}
          >
            <Stack.Protected guard={!signedIn} redirectTo={home}>
              {SIGNED_OUT.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected
              // Starting a business, and its owner's verification details,
              // which are sent while the counter is already open.
              guard={
                signedIn &&
                (place === "APPLY" || (ready && membership.role === "OWNER"))
              }
              redirectTo={home}
            >
              {APPLYING.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected
              guard={signedIn && (place === "APPLY" || ready)}
              redirectTo={home}
            >
              {ACCOUNT.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={signedIn} redirectTo={home}>
              {HELP.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected
              guard={signedIn && place === "HOME" && !ready}
              redirectTo={home}
            >
              {SETTING_UP.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={signedIn && ready} redirectTo={home}>
              {COUNTER.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={signedIn && ready} redirectTo={home}>
              {MANAGING.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
          </Stack>
        )}
        <ToastHost />
        <ConfirmHost />
        <ShareHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
