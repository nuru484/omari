import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button } from "./kit";
import { Sheet } from "./sheet";
import { Text } from "./text";
import { color, font, space } from "./theme";

interface Ask {
  body?: string;
  /** null makes it a one-button notice. */
  cancel?: string | null;
  confirm: string;
  title: string;
  tone?: "primary" | "danger";
}
interface Pick {
  options: readonly { detail?: string; label: string }[];
  title: string;
}
type Pending =
  | (Ask & { resolve: (ok: boolean) => void })
  | (Pick & { choose: (at: number) => void });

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

/** Offers a few ways to do something. Resolves to the one chosen, or null. */
export function pick(from: Pick): Promise<null | number> {
  return new Promise((resolve) => {
    if (show)
      show({
        ...from,
        choose: (at) => {
          resolve(at < 0 ? null : at);
        },
      });
    else resolve(null);
  });
}

/** Every short question on the phone, in a drawer (UI-SPEC 3.7). */
export function ConfirmHost() {
  // What was asked stays drawn while the drawer goes down.
  const [asked, setAsked] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    show = (pending) => {
      setAsked(pending);
      setOpen(true);
    };
    return () => {
      show = null;
    };
  }, []);
  const answer = (value: boolean | number) => {
    if (!asked || !open) return;
    if ("resolve" in asked) asked.resolve(value === true);
    else asked.choose(typeof value === "number" ? value : -1);
    setOpen(false);
  };
  return (
    <Sheet
      open={open}
      {...(asked && "options" in asked ? { title: asked.title } : {})}
      onClose={() => {
        answer(false);
      }}
    >
      {!asked ? null : "options" in asked ? (
        asked.options.map((option, at) => (
          <Pressable
            key={option.label}
            accessibilityRole="button"
            onPress={() => {
              answer(at);
            }}
            style={({ pressed }) => [st.option, pressed && st.pressed]}
          >
            <Text style={st.label}>{option.label}</Text>
            {option.detail ? (
              <Text style={st.detail}>{option.detail}</Text>
            ) : null}
          </Pressable>
        ))
      ) : (
        <>
          <Text style={st.title} accessibilityRole="header">
            {asked.title}
          </Text>
          {asked.body ? <Text style={st.body}>{asked.body}</Text> : null}
          <View style={st.actions}>
            <Button
              label={asked.confirm}
              tone={asked.tone ?? "primary"}
              onPress={() => {
                answer(true);
              }}
            />
            {asked.cancel !== null ? (
              <Button
                label={asked.cancel ?? "Cancel"}
                tone="secondary"
                onPress={() => {
                  answer(false);
                }}
              />
            ) : null}
          </View>
        </>
      )}
    </Sheet>
  );
}

const st = StyleSheet.create({
  title: {
    fontSize: 21,
    fontWeight: "700",
    lineHeight: 28,
    letterSpacing: -0.3,
    color: color.text,
  },
  body: {
    marginTop: space.sm,
    fontSize: font.body,
    lineHeight: 22,
    color: color.muted,
  },
  actions: { gap: 10, marginTop: space.xl },
  option: { minHeight: 56, justifyContent: "center", gap: 1 },
  pressed: { opacity: 0.55 },
  label: { fontSize: font.body, color: color.text },
  detail: { fontSize: font.small, color: color.muted },
});
