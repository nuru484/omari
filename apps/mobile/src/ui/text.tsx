import type { ComponentProps } from "react";
import {
  Text as RNText,
  TextInput as RNTextInput,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from "react-native";

/*
 * Atkinson Hyperlegible Next: it tells 0 from O and 1 from l, which matters
 * for amounts and codes read in sunlight. Android has no app-wide default
 * font and does not derive bold from a custom one, so these wrappers pick
 * the file for each weight. Screens import Text and TextInput from here.
 */
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
export const FONTS = {
  "Atkinson-400": require("@expo-google-fonts/atkinson-hyperlegible-next/400Regular/AtkinsonHyperlegibleNext_400Regular.ttf"),
  "Atkinson-600": require("@expo-google-fonts/atkinson-hyperlegible-next/600SemiBold/AtkinsonHyperlegibleNext_600SemiBold.ttf"),
  "Atkinson-700": require("@expo-google-fonts/atkinson-hyperlegible-next/700Bold/AtkinsonHyperlegibleNext_700Bold.ttf"),
  "AtkinsonMono-500": require("@expo-google-fonts/atkinson-hyperlegible-mono/500Medium/AtkinsonHyperlegibleMono_500Medium.ttf"),
} as Record<string, number>;
/* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */

const weightOf = (weight: TextStyle["fontWeight"]): string => {
  const n = weight === "bold" ? 700 : Number(weight ?? 400) || 400;
  return n >= 700 ? "700" : n >= 500 ? "600" : "400";
};

function typeface(style: TextProps["style"]) {
  const flat = StyleSheet.flatten(style) ?? {};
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
      fontFamily: `Atkinson-${weightOf(flat.fontWeight)}`,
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
