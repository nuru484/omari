import { announcementKind, type NotificationView } from "@omari/core";
import { type Href, router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { noticePath, since } from "../lib/notices";
import { manage } from "../lib/runtime";
import { AnnouncementSheet } from "../ui/announcement";
import { Button, Empty, Group, Loading, Screen } from "../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../ui/manage";
import { Text } from "../ui/text";
import { color, font, space } from "../ui/theme";
import { toast } from "../ui/toast";

/** What the person should know: newest first, unread ones marked, gone when their time is up. */
export default function Notifications() {
  const id = useBusiness()?.businessId ?? "";
  const [older, setOlder] = useState<NotificationView[]>([]);
  const [next, setNext] = useState<null | string>();
  const [busy, setBusy] = useState(false);
  const { data, problem, reload } = useRemote(
    async () => {
      setOlder([]);
      setNext(undefined);
      return manage.notifications(id);
    },
    id,
    { keep: "notifications" },
  );
  // Read here before the server has said so.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [reading, setReading] = useState<NotificationView>();
  const rows = [...(data?.notifications ?? []), ...older];
  const after = next === undefined ? data?.next : next;
  const isRead = (one: NotificationView) => one.read || seen.has(one.id);
  const failed = (error: unknown) => {
    toast(failureText(error), "error");
  };

  const open = (one: NotificationView) => {
    if (!isRead(one)) {
      setSeen((was) => new Set([...was, one.id]));
      manage.readNotifications(id, [one.id]).catch(failed);
    }
    if (announcementKind(one.kind)) {
      setReading(one);
      return;
    }
    const path = noticePath(one.link) as Href | undefined;
    if (path) router.push(path);
    else if (one.link) toast("Open Omari on the web for this.", "info");
  };
  const readAll = () => {
    setSeen(new Set(rows.map((one) => one.id)));
    manage.readNotifications(id).then(() => reload(), failed);
  };
  const more = () => {
    if (!after) return;
    setBusy(true);
    manage
      .notifications(id, after)
      .then((page) => {
        setOlder((was) => [...was, ...page.notifications]);
        setNext(page.next);
      }, failed)
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Notifications"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      right={
        rows.some((one) => !isRead(one)) ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={12}
            onPress={readAll}
            style={({ pressed }) => pressed && s.pressed}
          >
            <Text style={s.all}>Read all</Text>
          </Pressable>
        ) : undefined
      }
    >
      <AnnouncementSheet
        one={reading}
        onClose={() => {
          setReading(undefined);
        }}
      />
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading kind="list" label="Opening your notifications" />
      ) : rows.length === 0 ? (
        <Empty text="Nothing new." />
      ) : (
        <Group>
          {rows.map((one) => {
            const read = isRead(one);
            return (
              <Pressable
                key={one.id}
                accessibilityRole="button"
                accessibilityLabel={`${read ? "" : "Unread. "}${one.title}. ${one.body}`}
                onPress={() => {
                  open(one);
                }}
                style={({ pressed }) => [
                  s.row,
                  !read && s.unread,
                  pressed && s.pressed,
                ]}
              >
                <View style={s.words}>
                  <Text
                    style={[s.title, read && s.titleRead]}
                    numberOfLines={2}
                  >
                    {one.title}
                  </Text>
                  <Text style={s.body} numberOfLines={3}>
                    {one.body}
                  </Text>
                </View>
                <View style={s.end}>
                  <Text style={s.when}>{since(one.createdAt, new Date())}</Text>
                  {read ? null : <View style={s.dot} />}
                </View>
              </Pressable>
            );
          })}
        </Group>
      )}
      {after ? (
        <Button label="Older" tone="secondary" busy={busy} onPress={more} />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  all: { fontSize: 14, fontWeight: "500", color: color.link },
  pressed: { opacity: 0.6 },
  row: {
    flexDirection: "row",
    gap: space.md,
    marginHorizontal: -space.lg,
    paddingVertical: 14,
    paddingHorizontal: space.lg,
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  unread: { backgroundColor: color.primaryFaint },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    fontSize: font.body,
    fontWeight: "600",
    lineHeight: 21,
    color: color.text,
  },
  titleRead: { fontWeight: "400" },
  body: { fontSize: font.small, lineHeight: 18, color: color.muted },
  end: { alignItems: "flex-end", gap: 8, paddingTop: 2 },
  when: { fontSize: 12, color: color.muted },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: color.primary,
  },
});
