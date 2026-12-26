import { can, mayOpenReport } from "@omari/core";
import { useNetInfo } from "@react-native-community/netinfo";
import { type Href, router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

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
import { Avatar } from "../../ui/avatar";
import { Bell } from "../../ui/bell";
import { type LucideIcon, Plus, QrCode, RefreshCw } from "../../ui/icons";
import { Banner, Button, Card, Group, Row, Screen, Tile } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";
import { UpdateBanner } from "../../ui/ota";
import { Text } from "../../ui/text";
import { color, font, radius, space } from "../../ui/theme";
import {
  DayAttention,
  DayCards,
  DayTotal,
  RecentSales,
  useToday,
} from "../../ui/today";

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

  const name = shop?.business ?? me?.name ?? "Omari";
  const sees = me !== null && mayOpenReport(me.role, "sales");
  const day = useToday(sees ? me.businessId : "");
  const quick: { href: Href; icon: LucideIcon; label: string }[] = [
    ...(sells
      ? [
          { href: "/sell" as Href, icon: Plus, label: "New sale" },
          { href: "/shop-qr" as Href, icon: QrCode, label: "Shop QR" },
        ]
      : []),
    ...manageable
      .filter(({ title }) => title === (sells ? "Customers" : "Products"))
      .map(({ href, icon, title }) => ({ href, icon, label: title })),
  ];

  return (
    <Screen
      quiet
      title={name}
      onRefresh={async () => {
        await sync();
        if (sees) await day.reload();
      }}
      right={
        <View style={s.bar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Your profile"
            hitSlop={6}
            onPress={() => {
              router.push("/profile");
            }}
            style={({ pressed }) => [s.who, pressed && { opacity: 0.6 }]}
          >
            <Avatar brand={me?.brand} name={name} size={40} />
            <Text style={s.name} numberOfLines={1}>
              {name}
            </Text>
          </Pressable>
          {me ? <Bell businessId={me.businessId} /> : null}
        </View>
      }
    >
      <UpdateBanner />
      {!online ? (
        <Banner tone="offline" text="Offline. You can still sell." />
      ) : null}
      {/* UI-SPEC 4.2 item 76: the first sync says what it is doing. */}
      {state.running && !state.ready ? (
        <Banner tone="info" text="Bringing your products to this phone." />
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
      {sees ? (
        <DayTotal day={day} {...(shop ? { branch: shop.branch } : {})} />
      ) : null}

      {quick.length > 0 ? (
        <View style={s.quick}>
          {quick.map((item, at) => (
            <Tile
              key={item.label}
              icon={item.icon}
              label={item.label}
              strong={at === 0}
              onPress={() => {
                router.push(item.href);
              }}
            />
          ))}
        </View>
      ) : null}

      {sees ? <DayCards day={day} /> : null}

      {verify ? (
        <View style={s.setup}>
          <Text style={s.setupTitle}>Finish setting up</Text>
          <Text style={s.setupText}>{verify}</Text>
          <Button
            label="Verify your business"
            onPress={() => {
              router.push("/apply");
            }}
          />
        </View>
      ) : null}

      {waiting || starting ? (
        <Card style={{ gap: 0, paddingVertical: 6 }}>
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
        </Card>
      ) : null}
      {sees ? <DayAttention day={day} /> : null}
      {sells ? <RecentSales businessId={me.businessId} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  bar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  who: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  name: { flex: 1, fontSize: font.body, fontWeight: "500", color: color.text },
  quick: {
    flexDirection: "row",
    justifyContent: "center",
    gap: space.lg,
    paddingVertical: space.sm,
  },
  setup: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.leaf,
    backgroundColor: color.primarySoft,
  },
  setupTitle: { fontSize: font.section, fontWeight: "600", color: color.text },
  setupText: {
    marginBottom: space.sm,
    fontSize: 14,
    lineHeight: 20,
    color: color.muted,
  },
});
