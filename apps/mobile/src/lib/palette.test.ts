import { describe, expect, it } from "vitest";

import { DARK, LIGHT, type Palette } from "../ui/palette";

/** WCAG's relative luminance, and the contrast of two colours. */
const light = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

/** Words, and what they are written on. */
const READ: [keyof Palette, keyof Palette][] = [
  ...(["bg", "surface", "raised", "quiet"] as const).flatMap((ground) =>
    (
      ["text", "label", "muted", "danger", "paid", "waiting", "link"] as const
    ).map((words): [keyof Palette, keyof Palette] => [words, ground]),
  ),
  ["text", "disc"],
  ["text", "primaryFaint"],
  ["onStrong", "strong"],
  ["onPrimary", "primary"],
  ["onDark", "primaryDeep"],
  ["onDark", "paidFill"],
  ["onDark", "dangerFill"],
  ["paid", "paidSoft"],
  ["waiting", "waitingSoft"],
  ["danger", "dangerSoft"],
  ["link", "primarySoft"],
  ["link", "leaf"],
];

describe("the words of each theme", () => {
  it.each([
    ["light", LIGHT],
    ["dark", DARK],
  ] as const)("can be read on what they stand on, %s", (_name, palette) => {
    const hard = READ.filter(
      ([words, ground]) => contrast(palette[words], palette[ground]) < 4.5,
    ).map(([words, ground]) => `${words} on ${ground}`);
    expect(hard).toEqual([]);
  });
});
