import { can, mayOpenReport } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { type Href, router } from "expo-router";
import { View } from "react-native";

import { roleWord } from "../../lib/manage";
import { placeFor, verifyNotice } from "../../lib/onboarding";
import {
  lock,
  sync,
  useLocal,
  useMemberships,
  useRelease,
  useShop,
  useSync,
} from "../../lib/runtime";
import { activeStaff } from "../../lib/staff";
import { Plus, QrCode, RefreshCw, ShieldCheck } from "../../ui/icons";
import { attentionSales, listVariants, unsyncedTooLong } from "../../lib/sales";
import { receiptsUnsent } from "../../lib/sync";
import {
  Banner,
  Body,
  Enter,
  Group,
  Row,
  Screen,
  SectionTitle,
  Tile,
} from "../../ui/kit";
import { useActsAsSelf } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";
import { UpdateBanner } from "../../ui/ota";
import { space } from "../../ui/theme";
import { Today } from "../../ui/today";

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

const QUICK = ["Customers", "Reports", "Products"];

export default function Home() {
  const net = useNetInfo();
  const online = net.isConnected !== false;
  const release = useRelease();
  const shop = useShop();
  const state = useSync();
  const memberships = useMemberships();
  const active = useLocal(activeStaff);
  const { businessId } = placeFor(memberships ?? []);
  const me = memberships?.find((m) => m.businessId === businessId);
  // What is shown follows whoever is active on the phone, not who signed in.
  const role = active?.role ?? me?.role;
  const sells = role !== undefined && can(role, "sale.create");
  // The server acts for whoever is signed in. A colleague who took the phone
  // over by their own PIN sells, and is offered nothing that would act as
  // the signed-in person: no managing, no PIN change, no signing out.
  const self = useActsAsSelf();
  const manageable =
    self && me ? MANAGE.filter((item) => can(me.role, item.permission)) : [];
  // Until Omari has verified the business, its owner is shown what is due.
  const verify = self && me ? verifyNotice(me) : null;
  // Nothing to sell yet: whoever may add products is shown how.
  const held = useLocal(listVariants);
  const late = useLocal(unsyncedTooLong);
  const unsent = useLocal(receiptsUnsent);
  const toLookAt = useLocal(attentionSales)?.length ?? 0;
  const starting =
    held?.length === 0 &&
    manageable.some((item) => item.permission === "catalogue.manage");

  // A few things done many times a day, beside the tabs.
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
    >
      <UpdateBanner />
      {!online ? (
        <Banner
          tone="offline"
          text="You're offline. Cash and credit sales still work."
        />
      ) : null}
      {/* UI-SPEC 4.2 item 76: the first sync says what it is doing. */}
      {state.running && !state.ready ? (
        <Banner
          tone="info"
          text="Bringing your products to this phone. It uses a little data, and pictures are not downloaded. If it stops, it carries on from where it was."
        />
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
          text="Sales made more than a day ago are still only on this phone. Connect to the internet so they are not lost."
          actionLabel="Sync now"
          onAction={() => {
            void sync();
          }}
        />
      ) : null}
      {unsent &&
      manageable.some((item) => item.href === "/manage/sms-credits") ? (
        <Banner
          tone="warning"
          text="Receipts are not being texted to customers: there are no SMS credits left."
          actionLabel="SMS credits"
          onAction={() => {
            router.push("/manage/sms-credits");
          }}
        />
      ) : null}
      {/* The server answers for whoever signed in, so only they are shown the day. */}
      {self && me && mayOpenReport(me.role, "sales") ? (
        <Enter index={0} style={{ gap: space.lg }}>
          <Today businessId={me.businessId} />
        </Enter>
      ) : null}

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
          {quick.length < 3 ? (
            <Tile
              icon={ShieldCheck}
              tint="#78909C"
              label="Switch staff"
              onPress={lock}
            />
          ) : null}
        </View>
      </Enter>

      <Enter index={2} style={{ gap: space.md }}>
        <SectionTitle>On this phone</SectionTitle>
        <Body muted>
          {active
            ? `${active.name}, ${roleWord(active.role)}`
            : "Nobody has entered a PIN on this phone yet."}
        </Body>
        <Group>
          <Row
            icon={RefreshCw}
            title="Sync"
            detail={
              toLookAt > 0
                ? `${syncLine(online, state)}. ${String(toLookAt)} to look at`
                : syncLine(online, state)
            }
            onPress={() => {
              router.push("/sync");
            }}
          />
          {starting ? (
            <Row
              icon={Plus}
              title="Add what you sell"
              detail="Scan, type, or import your first products"
              onPress={() => {
                router.push("/manage/first-products");
              }}
            />
          ) : null}
        </Group>
      </Enter>
    </Screen>
  );
}
