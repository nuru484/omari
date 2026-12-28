import { CircleAlert, CircleCheck, Info } from "./icons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "./text";
import { color, font, radius, space } from "./theme";

type Tone = "ok" | "error" | "info";
interface Item {
  id: number;
  text: string;
  tone: Tone;
}

let nextId = 1;
const listeners = new Set<(item: Item) => void>();

/** One line that hides itself. Never the only record of a failure. */
export function toast(text: string, tone: Tone = "ok") {
  const item = { id: nextId++, text, tone };
  for (const listener of listeners) listener(item);
}

const ICON = { ok: CircleCheck, error: CircleAlert, info: Info } as const;
// Tints that read on the dark toast.
const TINT = { ok: "#5CD69A", error: "#F97066", info: "#F0A30A" } as const;

export function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const add = (item: Item) => {
      setItems((current) => [...current.slice(-2), item]);
      // Errors stay long enough to read twice.
      setTimeout(
        () => {
          setItems((current) => current.filter((x) => x.id !== item.id));
        },
        item.tone === "error" ? 6000 : 3000,
      );
    };
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, []);
  return (
    <View
      pointerEvents="box-none"
      style={[st.host, { bottom: insets.bottom + 72 }]}
    >
      {items.map((item) => {
        const Icon = ICON[item.tone];
        return (
          <Animated.View
            key={item.id}
            entering={FadeInDown.duration(180)}
            exiting={FadeOutDown.duration(150)}
          >
            <Pressable
              onPress={() => {
                setItems((current) => current.filter((x) => x.id !== item.id));
              }}
              style={st.toast}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              accessibilityHint="Tap to dismiss"
            >
              <Icon size={20} color={TINT[item.tone]} />
              <Text style={st.text}>{item.text}</Text>
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  host: {
    position: "absolute",
    left: space.lg,
    right: space.lg,
    gap: space.sm,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 48,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: color.primaryDeep,
    borderRadius: radius.control,
  },
  text: { flex: 1, color: color.onDark, fontSize: font.body, lineHeight: 22 },
});
