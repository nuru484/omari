import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "./kit";
import { Text } from "./text";
import { color, font, radius, space } from "./theme";

interface Ask {
  body?: string;
  /** null makes it a one-button notice. */
  cancel?: string | null;
  confirm: string;
  title: string;
  tone?: "primary" | "danger";
}
type Pending = Ask & { resolve: (ok: boolean) => void };

let show: ((pending: Pending) => void) | null = null;

/**
 * Asks once, in plain words, before a destructive or money-moving action:
 * the title names the amount and the person. Resolves true on the confirm
 * button, false on cancel or the back button.
 */
export function confirm(ask: Ask): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...ask, resolve });
    else resolve(false);
  });
}

/** A bottom sheet, as every short question on the phone is (UI-SPEC 3.7). */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    show = setPending;
    return () => {
      show = null;
    };
  }, []);
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  return (
    <Modal
      visible={pending !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        close(false);
      }}
    >
      <Pressable
        style={st.scrim}
        accessibilityLabel="Dismiss"
        onPress={() => {
          if (pending?.cancel !== null) close(false);
        }}
      >
        {pending ? (
          <Pressable
            style={[st.sheet, { paddingBottom: space.xl + insets.bottom }]}
            accessibilityViewIsModal
          >
            <View style={st.handle} />
            <Text style={st.title} accessibilityRole="header">
              {pending.title}
            </Text>
            {pending.body ? <Text style={st.body}>{pending.body}</Text> : null}
            <View style={st.actions}>
              <Button
                label={pending.confirm}
                tone={pending.tone ?? "primary"}
                onPress={() => {
                  close(true);
                }}
              />
              {pending.cancel !== null ? (
                <Button
                  label={pending.cancel ?? "Cancel"}
                  tone="secondary"
                  onPress={() => {
                    close(false);
                  }}
                />
              ) : null}
            </View>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const st = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 41, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: color.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    gap: space.md,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.line,
    marginBottom: space.sm,
  },
  title: { fontSize: font.title, fontWeight: "700", color: color.text },
  body: { fontSize: font.body, lineHeight: 23, color: color.muted },
  actions: { gap: space.sm, marginTop: space.sm },
});
