import type { ComponentProps } from "react";
import {
  Text as RNText,
  TextInput as RNTextInput,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from "react-native";

/*
 * Host Grotesk is the app's one face, the nearest open one to Grey's, and
 * Atkinson Hyperlegible Mono carries codes, where a zero must not pass for
 * an O. Android has no app-wide default font and does not derive bold from
 * a custom one, so these wrappers pick the file for each weight. Screens
 * import Text and TextInput from here.
 */
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
export const FONTS = {
  "Host-400": require("@expo-google-fonts/host-grotesk/400Regular/HostGrotesk_400Regular.ttf"),
  "Host-500": require("@expo-google-fonts/host-grotesk/500Medium/HostGrotesk_500Medium.ttf"),
  "Host-600": require("@expo-google-fonts/host-grotesk/600SemiBold/HostGrotesk_600SemiBold.ttf"),
  "Host-700": require("@expo-google-fonts/host-grotesk/700Bold/HostGrotesk_700Bold.ttf"),
  "AtkinsonMono-500": require("@expo-google-fonts/atkinson-hyperlegible-mono/500Medium/AtkinsonHyperlegibleMono_500Medium.ttf"),
} as Record<string, number>;
/* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */

const weightOf = (weight: TextStyle["fontWeight"]): number =>
  weight === "bold" ? 700 : Number(weight ?? 400) || 400;

function typeface(style: TextProps["style"]) {
  const flat = StyleSheet.flatten(style) ?? {};
  const weight = weightOf(flat.fontWeight);
  // "monospace" asks for the code face: sale numbers, codes, references.
  if (flat.fontFamily === "monospace")
    return [
      style,
      { fontFamily: "AtkinsonMono-500", fontWeight: "normal" },
    ] as const;
  if (flat.fontFamily) return style;
  return [
    style,
    {
      fontFamily: `Host-${weight >= 700 ? "700" : weight >= 600 ? "600" : weight >= 500 ? "500" : "400"}`,
      fontWeight: "normal",
    },
  ] as const;
}

/**
 * Large-text settings are honoured up to this multiple. Past it, money and
 * actions would clip, which the spec forbids.
 */
export const MAX_TEXT_SCALE = 1.5;

export function Text({
  style,
  maxFontSizeMultiplier = MAX_TEXT_SCALE,
  ...props
}: ComponentProps<typeof RNText>) {
  return (
    <RNText
      {...props}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={typeface(style)}
    />
  );
}

export function TextInput({
  style,
  maxFontSizeMultiplier = MAX_TEXT_SCALE,
  ...props
}: ComponentProps<typeof RNTextInput>) {
  return (
    <RNTextInput
      {...props}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      style={typeface(style)}
    />
  );
}
