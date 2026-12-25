import { BRAND_GOLD, LOGO } from "@omari/core";
import Svg, { Path } from "react-native-svg";

import { color } from "./theme";

/** The O of the logo alone. `onDark` turns its black half white. */
export function BrandMark({
  onDark = false,
  size = 40,
}: {
  onDark?: boolean;
  size?: number;
}) {
  return (
    <Svg width={size * 1.04} height={size} viewBox={LOGO.iconBox}>
      <Path fill={BRAND_GOLD} fillRule="evenodd" d={LOGO.gold} />
      <Path
        fill={onDark ? color.onDark : color.text}
        fillRule="evenodd"
        d={LOGO.arc}
      />
    </Svg>
  );
}

/** The whole name, `height` high. */
export function BrandLogo({
  height = 40,
  onDark = false,
}: {
  height?: number;
  onDark?: boolean;
}) {
  return (
    <Svg
      accessibilityLabel="Omari"
      width={height * 3.86}
      height={height}
      viewBox={LOGO.nameBox}
    >
      <Path fill={BRAND_GOLD} fillRule="evenodd" d={LOGO.gold} />
      <Path
        fill={onDark ? color.onDark : color.text}
        fillRule="evenodd"
        d={LOGO.arc + LOGO.word}
      />
    </Svg>
  );
}
