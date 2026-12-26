import type { OnboardingView } from "@omari/core";

import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import {
  CameraRefused,
  capturePhoto,
  type CaptureSource,
  FileTooBig,
  NeedsNewerApp,
  pickPdf,
} from "../lib/capture";
import { setApplication } from "../lib/runtime";
import { Check, Camera, Circle, CircleCheck, FileText, Image } from "./icons";
import { Body, Button } from "./kit";
import { Text } from "./text";
import { color, font, radius, space, touch, raised } from "./theme";

/**
 * Runs one change to the application: the server's answer becomes the
 * application on screen, and a refusal is worded for a banner. By default a
 * saved step goes back to the application's list.
 */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const save = (
    work: () => Promise<OnboardingView>,
    then: () => void = () => {
      router.back();
    },
  ): Promise<void> => {
    setBusy(true);
    setFailure(undefined);
    return work()
      .then(
        (view) => {
          setApplication(view);
          then();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return { busy, failure, save, setFailure };
}

/** A yes that must be given before going on, such as agreeing to the terms. */
export function Agree({
  checked,
  help,
  label,
  onChange,
}: {
  checked: boolean;
  /** Under it, smaller: what saying yes means. */
  help?: string;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => {
        onChange(!checked);
      }}
      style={({ pressed }) => [s.agree, pressed && s.pressed]}
    >
      <View style={[s.tick, checked && s.ticked]}>
        {checked ? (
          <Check size={16} color={color.onPrimary} strokeWidth={3} />
        ) : null}
      </View>
      <View style={s.agreeWords}>
        <Text style={s.agreeLabel}>{label}</Text>
        {help ? <Text style={s.agreeHelp}>{help}</Text> : null}
      </View>
    </Pressable>
  );
}

/** One of a few answers, each a full-width row a thumb can hit. */
export function Choice<T extends string>({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: T) => void;
  options: readonly { label: string; value: T }[];
  value: null | T;
}) {
  // Two or three short answers stand side by side, as tabs do.
  if (
    options.length <= 3 &&
    options.every(({ label: word }) => word.length <= 14)
  )
    return (
      <View
        style={s.tabs}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
      >
        {options.map((option) => {
          const chosen = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ checked: chosen }}
              onPress={() => {
                onChange(option.value);
              }}
              style={({ pressed }) => [
                s.tab,
                chosen && s.tabChosen,
                pressed && s.pressed,
              ]}
            >
              <Text
                style={[s.tabText, chosen && s.tabTextChosen]}
                numberOfLines={1}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  return (
    <View style={s.group} accessibilityRole="radiogroup">
      <Text style={s.label}>{label}</Text>
      {options.map((option) => {
        const chosen = option.value === value;
        const Mark = chosen ? CircleCheck : Circle;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: chosen }}
            onPress={() => {
              onChange(option.value);
            }}
            style={({ pressed }) => [
              s.option,
              chosen && s.optionChosen,
              pressed && s.pressed,
            ]}
          >
            <Mark size={22} color={chosen ? color.primary : color.muted} />
            <Text style={[s.optionText, chosen && s.optionTextChosen]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * One photo of the application: take it or choose it, see that it was
 * added, and take it again. Where a scan will do as well, a PDF may be
 * chosen instead. It is sent as soon as it is taken, so nothing waits on
 * a Save button.
 */
export function PhotoField({
  added,
  front = false,
  help,
  label,
  onPhoto,
  pdf = false,
}: {
  added: boolean;
  /** Opens the front camera, for a selfie. */
  front?: boolean;
  help?: string;
  label: string;
  /** Sends the photo. A rejection is shown under the buttons. */
  onPhoto: (photo: Blob) => Promise<void>;
  /** Also takes a PDF, for a document that is often scanned. */
  pdf?: boolean;
}) {
  const [busy, setBusy] = useState<CaptureSource | null>(null);
  const [problem, setProblem] = useState<string>();

  const take = (source: CaptureSource) => {
    setBusy(source);
    setProblem(undefined);
    (source === "pdf" ? pickPdf() : capturePhoto(source, { front }))
      .then((file) => (file ? onPhoto(file) : undefined))
      .catch((error: unknown) => {
        setProblem(
          error instanceof CameraRefused
            ? "Omari cannot use the camera. Allow it in your phone's settings, or choose a photo from the gallery."
            : error instanceof FileTooBig
              ? "That file is too big. Choose one under 5 MB, or take a photo instead."
              : error instanceof NeedsNewerApp
                ? "Update Omari to choose a PDF. A photo works now."
                : failureText(error),
        );
      })
      .finally(() => {
        setBusy(null);
      });
  };

  return (
    <View style={s.group}>
      <Text style={s.label}>{label}</Text>
      <Body muted>{help}</Body>
      {added ? (
        <View style={s.added} accessibilityLiveRegion="polite">
          <CircleCheck size={20} color={color.paid} />
          <Text style={s.addedText}>Added</Text>
        </View>
      ) : null}
      <Button
        icon={Camera}
        label={added ? "Take it again" : "Take photo"}
        tone={added ? "secondary" : "primary"}
        busy={busy === "camera"}
        {...(busy !== null && busy !== "camera" ? { disabledReason: "" } : {})}
        onPress={() => {
          take("camera");
        }}
      />
      <Button
        icon={Image}
        label="Choose from gallery"
        tone="text"
        busy={busy === "gallery"}
        {...(busy !== null && busy !== "gallery" ? { disabledReason: "" } : {})}
        onPress={() => {
          take("gallery");
        }}
      />
      {pdf ? (
        <Button
          icon={FileText}
          label="Choose a PDF"
          tone="text"
          busy={busy === "pdf"}
          {...(busy !== null && busy !== "pdf" ? { disabledReason: "" } : {})}
          onPress={() => {
            take("pdf");
          }}
        />
      ) : null}
      {problem ? (
        <Text style={s.problem} accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  agree: {
    flexDirection: "row",
    gap: space.md,
    minHeight: touch,
    padding: space.lg,
    borderRadius: 12,
    backgroundColor: color.surface,
    ...raised,
  },
  tick: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    borderWidth: 2,
    borderColor: "#B4AFA4",
  },
  ticked: { borderColor: color.primary, backgroundColor: color.primary },
  agreeWords: { flex: 1, minWidth: 0, gap: 3 },
  agreeLabel: {
    fontSize: font.body,
    fontWeight: "600",
    lineHeight: 24,
    color: color.text,
  },
  agreeHelp: { fontSize: font.small, lineHeight: 20, color: color.muted },
  tabs: {
    flexDirection: "row",
    backgroundColor: color.surface,
    borderRadius: radius.control,
    ...raised,
  },
  tab: {
    flex: 1,
    minHeight: touch,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderBottomWidth: 3,
    borderColor: "transparent",
  },
  tabChosen: { borderColor: color.primary },
  tabText: { fontSize: 15, fontWeight: "600", color: color.muted },
  tabTextChosen: { color: color.text },
  group: { gap: space.sm },
  label: { fontSize: font.small, fontWeight: "600", color: color.text },
  option: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: radius.control,
    backgroundColor: color.surface,
  },
  optionChosen: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  optionText: { flex: 1, fontSize: font.body, color: color.text },
  optionTextChosen: { fontWeight: "600" },
  pressed: { opacity: 0.7 },
  added: { flexDirection: "row", alignItems: "center", gap: space.sm },
  addedText: { fontSize: font.body, fontWeight: "600", color: color.paid },
  problem: { fontSize: font.small, lineHeight: 20, color: color.danger },
});
