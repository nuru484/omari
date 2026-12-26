import { can, mayOpenReport } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { type Href, router } from "expo-router";
import { View } from "react-native";

import { verifyNotice } from "../../lib/onboarding";
import {
  sync,
  useLocal,
  useRelease,
  useShop,
  useSync,
} from "../../lib/runtime";
import { attentionSales, listVariants, unsyncedTooLong } from "../../lib/sales";
import { receiptsUnsent } from "../../lib/sync";
import { Bell } from "../../ui/bell";
import { Plus, QrCode, RefreshCw } from "../../ui/icons";
import { Banner, Enter, Group, Row, Screen, Tile } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";
import { UpdateBanner } from "../../ui/ota";
import { space } from "../../ui/theme";
import { Today } from "../../ui/today";

const QUICK = ["Customers", "Reports", "Products"];

/** What the phone still holds or could not send; null while all is well. */
function syncLine(
  state: { error: string | null; waiting: number },
  toLookAt: number,
): null | string {
  const parts = [
    state.waiting > 0 ? `${String(state.waiting)} waiting to sync` : null,
    state.waiting === 0 && state.error && state.error !== "OFFLINE"
      ? "Could not sync"
      : null,
    toLookAt > 0 ? `${String(toLookAt)} to look at` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * The shop's day and the few things done many times in it. Everything else
 * on it appears only when something needs doing.
 */
export default function Home() {
  const online = useNetInfo().isConnected !== false;
  const release = useRelease();
  const shop = useShop();
  const state = useSync();
  const me = useBusiness();
  const sells = me !== null && can(me.role, "sale.create");
  const manageable = me
    ? MANAGE.filter((item) => can(me.role, item.permission))
    : [];
  // Until Omari has verified the business, its owner is shown what is due.
  const verify = me ? verifyNotice(me) : null;
  const held = useLocal(listVariants);
  const late = useLocal(unsyncedTooLong);
  const unsent = useLocal(receiptsUnsent);
  const toLookAt = useLocal(attentionSales)?.length ?? 0;
  const waiting = syncLine(state, toLookAt);
  // Nothing to sell yet: whoever may add products is shown how.
  const starting =
    state.ready &&
    held?.length === 0 &&
    manageable.some((item) => item.permission === "catalogue.manage");

  const quick = [
    ...(sells
      ? [
          {
            href: "/shop-qr" as Href,
            icon: QrCode,
            label: "Shop QR",
            tint: "#2E9E4F",
          },
        ]
      : []),
    ...manageable
      .filter(({ title }) => QUICK.includes(title))
      .map(({ href, icon, tint, title }) => ({
        href,
        icon,
        label: title,
        tint,
      })),
  ].slice(0, 3);

  return (
    <Screen
      title={shop?.business ?? me?.name ?? "Omari"}
      {...(shop ? { subtitle: shop.branch } : {})}
      onRefresh={sync}
      {...(me ? { right: <Bell businessId={me.businessId} /> } : {})}
    >
      <UpdateBanner />
      {!online ? (
        <Banner tone="offline" text="Offline. You can still sell." />
      ) : null}
      {/* UI-SPEC 4.2 item 76: the first sync says what it is doing. */}
      {state.running && !state.ready ? (
        <Banner tone="info" text="Bringing your products to this phone." />
      ) : null}
      {verify ? (
        <Banner
          tone="warning"
          text={verify}
          actionLabel="Verify"
          onAction={() => {
            router.push("/apply");
          }}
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
      {/* Uninstalling cannot be stopped, so the phone says it plainly (design 7.10). */}
      {late ? (
        <Banner
          tone="warning"
          text="Some sales are still only on this phone. Connect to the internet."
          actionLabel="Sync now"
          onAction={() => {
            void sync();
          }}
        />
      ) : null}
      {unsent && manageable.some((item) => item.title === "Offers") ? (
        <Banner
          tone="warning"
          text="No texts left, so receipts are not being sent."
          actionLabel="See texts"
          onAction={() => {
            router.push("/manage/sms-credits");
          }}
        />
      ) : null}
      {me && mayOpenReport(me.role, "sales") ? (
        <Enter index={0} style={{ gap: space.lg }}>
          <Today businessId={me.businessId} />
        </Enter>
      ) : null}

      {quick.length > 0 ? (
        <Enter index={1}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            {quick.map((item) => (
              <Tile
                key={item.label}
                icon={item.icon}
                tint={item.tint}
                label={item.label}
                onPress={() => {
                  router.push(item.href);
                }}
              />
            ))}
          </View>
        </Enter>
      ) : null}

      {waiting || starting ? (
        <Enter index={2}>
          <Group>
            {starting ? (
              <Row
                icon={Plus}
                title="Add what you sell"
                onPress={() => {
                  router.push("/manage/first-products");
                }}
              />
            ) : null}
            {waiting ? (
              <Row
                icon={RefreshCw}
                title={waiting}
                onPress={() => {
                  router.push("/sync");
                }}
              />
            ) : null}
          </Group>
        </Enter>
      ) : null}
    </Screen>
  );
}
