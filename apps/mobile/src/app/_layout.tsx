import "../lib/polyfill";

import { useFonts } from "expo-font";
import { type Href, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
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
import { Banner, Body, Button, Loading, Screen } from "../ui/kit";
import { useActsAsSelf } from "../ui/manage";
import { useUpdateCheck } from "../ui/ota";
import { Unlock } from "../ui/pin";
import { FONTS } from "../ui/text";
import { color } from "../ui/theme";
import { ToastHost } from "../ui/toast";

type Gate = "booting" | "ready" | { error: string };

// Four sets of screens, and a person sees one of them: the way in for
// anyone signed out, the application until a business of theirs is approved
// (design 7.2), setting up their PIN and this phone (design 7.3), and the
// counter after. A screen that stops being allowed is left at once, so
// signing in, approval, a phone's approval and signing out each move the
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
// the terms they agree to. Open while applying, and at the counter only to
// the person signed in (a colleague on their PIN manages nothing).
const ACCOUNT = ["account", "legal"];
// Open to anyone signed in, whatever they are in the middle of.
const HELP = ["help"];
// A developer's own screens: the kit, and the checks a new phone must pass.
// Named here so that no screen is ever outside a rule: left out, one of
// them became the first screen a signed-out person saw.
const DEVELOPER = ["kit", "checks"];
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
  "sync",
  "pay/[id]",
  "update",
];
// The server acts for whoever is signed in, so these open only while that
// person is the one active on the phone: a colleague who took it over by
// their own PIN sells, and manages nothing.
const MANAGING = [
  "manage/products",
  "manage/product",
  "manage/product-edit",
  "manage/scan",
  "manage/customers",
  "manage/customer-credit",
  "manage/sms-credits",
  "manage/expenses",
  "manage/reports",
  "manage/report",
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
  "manage/staff",
  "manage/invite",
  "manage/member",
  "manage/branches",
  "manage/payouts",
  "manage/payout",
  "manage/issues",
  "manage/issue",
  "manage/branch",
  "manage/devices",
  "manage/device",
  "manage/transfer",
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
  const self = useActsAsSelf();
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
          <Loading label="Opening Omari" />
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
              <Body muted>
                After the first time, Omari opens without internet.
              </Body>
            </Screen>
          ) : (
            <Loading label="Opening your business" />
          )
        ) : signedIn && ready && locked ? (
          // The counter is shut: whoever holds the phone gives their PIN.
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
                (place === "APPLY" ||
                  (ready && self && membership.role === "OWNER"))
              }
              redirectTo={home}
            >
              {APPLYING.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected
              guard={signedIn && (place === "APPLY" || (ready && self))}
              redirectTo={home}
            >
              {ACCOUNT.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={__DEV__ && signedIn} redirectTo={home}>
              {DEVELOPER.map((name) => (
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
            <Stack.Protected
              guard={signedIn && ready && self}
              redirectTo={home}
            >
              {MANAGING.map((name) => (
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
