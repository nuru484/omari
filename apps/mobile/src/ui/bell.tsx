import type { NotificationPage } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";

import { freshNotice } from "../lib/notices";
import { manage } from "../lib/runtime";
import { Bell as BellIcon } from "./icons";
import { Text } from "./text";
import { color, touch } from "./theme";
import { toast } from "./toast";

const EVERY_MS = 60_000;

/**
 * The bell on Home, with how many wait unread. It asks again each minute
 * while the app is in front, and says a new one once as it arrives. With
 * no network it keeps the last count.
 */
export function Bell({ businessId }: { businessId: string }) {
  const [page, setPage] = useState<NotificationPage | null>(null);
  const known = useRef<string>(undefined);
  const look = useCallback(() => {
    if (AppState.currentState !== "active") return;
    manage.notifications(businessId).then(
      (next) => {
        const fresh = freshNotice(known.current, next.notifications);
        known.current = next.notifications[0]?.id ?? "";
        if (fresh) toast(fresh.title, "info");
        setPage(next);
      },
      () => undefined,
    );
  }, [businessId]);
  useFocusEffect(look);
  useEffect(() => {
    const timer = setInterval(look, EVERY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [look]);
  const unread = page?.unread ?? 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        unread > 0
          ? `Notifications, ${String(unread)} unread`
          : "Notifications, none unread"
      }
      onPress={() => {
        router.push("/notifications");
      }}
      style={({ pressed }) => [s.bell, pressed && s.pressed]}
    >
      <BellIcon size={24} color={color.onDark} />
      {unread > 0 ? (
        <View style={s.badge}>
          <Text style={s.count}>{unread > 99 ? "99+" : String(unread)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  bell: {
    width: touch,
    height: touch,
    marginRight: -10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: touch / 2,
  },
  pressed: { backgroundColor: "rgba(255,255,255,0.14)" },
  badge: {
    position: "absolute",
    top: 5,
    right: 3,
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
  },
  count: {
    fontSize: 11,
    fontWeight: "700",
    lineHeight: 15,
    color: color.onPrimary,
  },
});
