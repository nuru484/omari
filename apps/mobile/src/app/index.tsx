import { useNetInfo } from "@react-native-community/netinfo";
import { router } from "expo-router";
import { ClipboardCheck, LayoutGrid } from "../ui/icons";

import { refreshRelease, useRelease } from "../lib/runtime";
import { Banner, Row, Screen, SectionTitle } from "../ui/kit";

export default function Home() {
  const net = useNetInfo();
  const release = useRelease();
  return (
    <Screen
      title="Omari"
      onRefresh={async () => {
        await refreshRelease();
      }}
    >
      {net.isConnected === false ? (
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
