import { type ReactNode, useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";

import { API_URL } from "../lib/runtime";

/**
 * A picture the API keeps, by its path there. What stands in for it shows
 * when there is none, and when it cannot be fetched: a phone sells offline.
 */
export function Pic({
  instead,
  path,
  style,
}: {
  instead: ReactNode;
  path: null | string | undefined;
  style: StyleProp<ImageStyle>;
}) {
  const [failed, setFailed] = useState<string>();
  return path && failed !== path ? (
    <Image
      source={{ uri: `${API_URL}/v1${path}` }}
      style={style}
      accessibilityIgnoresInvertColors
      onError={() => {
        setFailed(path);
      }}
    />
  ) : (
    instead
  );
}
