import type { BrandingView } from "@omari/core";
import { Image, StyleSheet, View } from "react-native";

import { API_URL } from "../lib/runtime";
import { initials } from "./kit";
import { Pic } from "./pic";
import { Text } from "./text";
import { color } from "./theme";

/** A business's own logo, or a person's initials, in a circle. */
export function Avatar({
  brand,
  name,
  photoUrl,
  size,
}: {
  brand?: BrandingView | undefined;
  name: string;
  /** A person's photo, as a path under the API. */
  photoUrl?: null | string | undefined;
  size: number;
}) {
  const round = { borderRadius: size / 2, height: size, width: size };
  return brand?.logoUrl ? (
    <Image
      source={{ uri: `${API_URL}/v1${brand.logoUrl}` }}
      style={[round, s.edge]}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  ) : (
    <Pic
      path={photoUrl}
      style={round}
      instead={
        <View style={[round, s.mark]}>
          <Text style={[s.letters, { fontSize: size * 0.36 }]}>
            {initials(name) || "#"}
          </Text>
        </View>
      }
    />
  );
}

const s = StyleSheet.create({
  edge: { backgroundColor: color.surface },
  letters: { fontWeight: "500", color: color.text },
  mark: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.disc,
  },
});
