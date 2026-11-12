import type { ComponentProps } from "react";
import {
  Text as RNText,
  TextInput as RNTextInput,
  StyleSheet,
  type TextProps,
  type TextStyle,
} from "react-native";

/*
 * Figtree is what is read, Bricolage Grotesque what is announced (names,
 * titles and the large amounts), and Atkinson Hyperlegible Mono carries
 * codes, where a zero must not pass for an O. Android has no app-wide
 * default font and does not derive bold from a custom one, so these
 * wrappers pick the file for each weight. Screens import Text and
 * TextInput from here.
 */
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
export const FONTS = {
  "Figtree-400": require("@expo-google-fonts/figtree/400Regular/Figtree_400Regular.ttf"),
  "Figtree-600": require("@expo-google-fonts/figtree/600SemiBold/Figtree_600SemiBold.ttf"),
  "Figtree-700": require("@expo-google-fonts/figtree/700Bold/Figtree_700Bold.ttf"),
  "Bricolage-600": require("@expo-google-fonts/bricolage-grotesque/600SemiBold/BricolageGrotesque_600SemiBold.ttf"),
  "Bricolage-700": require("@expo-google-fonts/bricolage-grotesque/700Bold/BricolageGrotesque_700Bold.ttf"),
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
        fontFamily: weight >= 700 ? "Bricolage-700" : "Bricolage-600",
        fontWeight: "normal",
      },
    ] as const;
  if (flat.fontFamily) return style;
  return [
    style,
    {
      fontFamily: `Figtree-${weight >= 700 ? "700" : weight >= 500 ? "600" : "400"}`,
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
