import { useNetInfo } from "@react-native-community/netinfo";
import { router } from "expo-router";

import { HAS_DEVICE, sync, useRelease, useShop, useSync } from "../lib/runtime";
import { Banknote, ClipboardCheck, LayoutGrid, ReceiptText } from "../ui/icons";
import { Banner, Body, Row, Screen, SectionTitle } from "../ui/kit";

/** "Up to date", "3 waiting to sync" or "Offline": always in words (UI-SPEC 2.1). */
function syncLine(
  online: boolean,
  state: { error: string | null; running: boolean; waiting: number },
): string {
  if (state.waiting > 0)
    return `${String(state.waiting)} waiting to sync${online ? "" : ". Offline"}`;
  if (!online || state.error === "OFFLINE") return "Offline";
  if (state.running) return "Syncing";
  return state.error ? "Could not sync. Pull down to try again." : "Up to date";
}

export default function Home() {
  const net = useNetInfo();
  const online = net.isConnected !== false;
  const release = useRelease();
  const shop = useShop();
  const state = useSync();
  return (
    <Screen
      title={shop?.business ?? "Omari"}
      {...(shop ? { subtitle: shop.branch } : {})}
      onRefresh={sync}
    >
      {!online ? (
        <Banner
          tone="offline"
          text="You're offline. Cash and credit sales still work."
        />
      ) : null}
      {release.updateRequired ? (
        <Banner
          tone="warning"
          text="Update Omari to keep taking payments."
          actionLabel="Update"
          onAction={() => {
            router.push("/update");
          }}
        />
      ) : null}
      {!HAS_DEVICE ? (
        <Banner
          tone="info"
          text="This phone is not set up yet. Run the seed, then restart the bundler."
        />
      ) : (
        <>
          <Body muted>{syncLine(online, state)}</Body>
          <Row
            icon={Banknote}
            title="Sell"
            detail="Take cash for what you sell"
            onPress={() => {
              router.push("/sell");
            }}
          />
          <Row
            icon={ReceiptText}
            title="Sales"
            detail="What this phone has sold"
            onPress={() => {
              router.push("/sales");
            }}
          />
        </>
      )}
      {__DEV__ ? (
        <>
          <SectionTitle>Build tools</SectionTitle>
          <Row
            icon={ClipboardCheck}
            title="Phone checks"
            detail="Encrypted store, sale rules on this phone, server"
            onPress={() => {
              router.push("/checks");
            }}
          />
          <Row
            icon={LayoutGrid}
            title="Kit reference"
            detail="Every component in every state"
            onPress={() => {
              router.push("/kit");
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
