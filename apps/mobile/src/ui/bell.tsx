import type { NotificationPage } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";

import { freshNotice } from "../lib/notices";
import { manage } from "../lib/runtime";
import { Bell as BellIcon } from "./icons";
import { BarButton } from "./kit";
import { Text } from "./text";
import { color } from "./theme";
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
    <BarButton
      label={
        unread > 0
          ? `Notifications, ${String(unread)} unread`
          : "Notifications, none unread"
      }
      onPress={() => {
        router.push("/notifications");
      }}
    >
      <BellIcon size={21} color={color.text} strokeWidth={1.9} />
      {unread > 0 ? (
        <View style={s.badge}>
          <Text style={s.count}>{unread > 99 ? "99+" : String(unread)}</Text>
        </View>
      ) : null}
    </BarButton>
  );
}

const s = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -4,
    right: -5,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: color.surface,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.danger,
  },
  count: {
    fontSize: 10.5,
    fontWeight: "700",
    lineHeight: 14,
    color: color.onDark,
  },
});
