import type { OnboardingView } from "@omari/core";

import { router } from "expo-router";
import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";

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
import {
  Camera,
  Check,
  ChevronDown,
  CircleCheck,
  FileText,
  Image,
} from "./icons";
import { Body, Button } from "./kit";
import { Sheet } from "./sheet";
import { Text } from "./text";
import { color, font, radius, space, touch } from "./theme";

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

/** The white half of a two or three way switch slides under the answer chosen. */
function Switcher<T extends string>({
  label,
  onChange,
  options,
  value,
}: ChoiceProps<T>) {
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
            style={[s.tab, chosen && s.tabChosen]}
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
}

interface ChoiceProps<T extends string> {
  label: string;
  onChange: (value: T) => void;
  options: readonly { label: string; value: T }[];
  value: null | T;
}

/**
 * One of a few answers. Two or three short ones stand side by side; any
 * more are a box that opens a sheet to choose from, so a long list never
 * pushes the rest of the form off the screen.
 */
export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { label, onChange, options, value } = props;
  const [open, setOpen] = useState(false);
  if (
    options.length <= 3 &&
    options.every(({ label: word }) => word.length <= 14)
  )
    return <Switcher {...props} />;
  const chosen = options.find((option) => option.value === value);
  // "Cashier. Sells and takes payments": the name first, the rest under it.
  const [name = "", ...more] = (chosen?.label ?? "").split(". ");
  const close = () => {
    setOpen(false);
  };
  return (
    <View style={s.group}>
      <Text style={s.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${chosen ? chosen.label : "not chosen"}`}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={({ pressed }) => [s.select, pressed && s.pressed]}
      >
        <Text
          style={[s.selectText, !chosen && { color: color.hint }]}
          numberOfLines={1}
        >
          {chosen ? name : "Choose"}
        </Text>
        <ChevronDown size={20} color={color.text} />
      </Pressable>
      {more.length > 0 ? (
        <Text style={s.selectHelp}>{more.join(". ")}</Text>
      ) : null}
      <Sheet open={open} onClose={close} title={label}>
        <View accessibilityRole="radiogroup">
          {options.map((option) => {
            const on = option.value === value;
            const [word = "", ...rest] = option.label.split(". ");
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => {
                  onChange(option.value);
                  close();
                }}
                style={({ pressed }) => [s.option, pressed && s.pressed]}
              >
                <View style={[s.radio, on && s.radioOn]}>
                  {on ? <View style={s.radioDot} /> : null}
                </View>
                <View style={s.agreeWords}>
                  <Text style={s.optionText}>{word}</Text>
                  {rest.length > 0 ? (
                    <Text style={s.agreeHelp}>{rest.join(". ")}</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Sheet>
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
    paddingVertical: space.sm,
  },
  tick: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: color.edgeStrong,
  },
  ticked: { borderColor: color.primary, backgroundColor: color.primary },
  agreeWords: { flex: 1, minWidth: 0, gap: 2 },
  agreeLabel: {
    fontSize: font.body,
    lineHeight: 24,
    color: color.text,
  },
  agreeHelp: { fontSize: font.small, lineHeight: 20, color: color.muted },
  tabs: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.quiet,
  },
  tab: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: 21,
  },
  tabChosen: { backgroundColor: color.surface },
  tabText: { fontSize: 14, color: color.muted },
  tabTextChosen: { fontWeight: "500", color: color.text },
  group: { gap: 7 },
  label: { fontSize: font.small, lineHeight: 19, color: color.label },
  select: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: color.edge,
    borderRadius: radius.control,
    backgroundColor: color.surface,
  },
  selectText: { flex: 1, fontSize: font.body, color: color.text },
  selectHelp: { fontSize: 13, lineHeight: 18, color: color.muted },
  option: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 10,
  },
  optionText: { fontSize: font.body, color: color.text },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: color.edgeStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: color.primary, borderWidth: 2 },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: color.primary,
  },
  pressed: { opacity: 0.6 },
  added: { flexDirection: "row", alignItems: "center", gap: space.sm },
  addedText: { fontSize: font.body, fontWeight: "600", color: color.paid },
  problem: { fontSize: font.small, lineHeight: 20, color: color.danger },
});
