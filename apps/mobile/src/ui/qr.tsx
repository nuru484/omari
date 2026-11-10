import { useMemo } from "react";
import Svg, { Path } from "react-native-svg";

import { qrPath } from "../lib/qr";

/** The quiet zone the standard asks for, in modules: scanners need it. */
const QUIET = 4;

/** A QR code, black on white whatever the theme, with its quiet zone. */
export function QrCode({ size, value }: { size: number; value: string }) {
  const { path, size: modules } = useMemo(() => qrPath(value), [value]);
  const box = modules + QUIET * 2;
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`${String(-QUIET)} ${String(-QUIET)} ${String(box)} ${String(box)}`}
      accessibilityRole="image"
      accessibilityLabel="QR code for the customer to scan"
    >
      <Path
        d={`M${String(-QUIET)} ${String(-QUIET)}h${String(box)}v${String(box)}h${String(-box)}z`}
        fill="#FFFFFF"
      />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}
