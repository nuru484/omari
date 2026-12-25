import type { ComponentProps } from "react";
import {
  Text as RNText,
  TextInput as RNTextInput,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from "react-native";

/*
 * Poppins is what is read, Balsamiq Sans what is announced (names,
 * titles and the large amounts), and Atkinson Hyperlegible Mono carries
 * codes, where a zero must not pass for an O. Android has no app-wide
 * default font and does not derive bold from a custom one, so these
 * wrappers pick the file for each weight. Screens import Text and
 * TextInput from here.
 */
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
export const FONTS = {
  "Poppins-400": require("@expo-google-fonts/poppins/400Regular/Poppins_400Regular.ttf"),
  "Poppins-600": require("@expo-google-fonts/poppins/600SemiBold/Poppins_600SemiBold.ttf"),
  "Poppins-700": require("@expo-google-fonts/poppins/700Bold/Poppins_700Bold.ttf"),
  "Balsamiq-700": require("@expo-google-fonts/balsamiq-sans/700Bold/BalsamiqSans_700Bold.ttf"),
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
  // "display" asks for the face of names, titles and large amounts.
  if (flat.fontFamily === "display")
    return [
      style,
      {
        fontFamily: "Balsamiq-700",
        fontWeight: "normal",
      },
    ] as const;
  if (flat.fontFamily) return style;
  return [
    style,
    {
      fontFamily: `Poppins-${weight >= 700 ? "700" : weight >= 500 ? "600" : "400"}`,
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
