import { type ReactNode, useContext } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { LucideIcon } from "./icons";
import { Ground, initials, ListTitle, Tile, type Tone } from "./kit";
import { Text } from "./text";
import { color, font, radius, space } from "./theme";

/*
 * What every page about one thing is built from: who or what it is with
 * the few things done to it, its figures side by side, its facts as named
 * lines, and its history under headings. Used by every such page, so they
 * read alike.
 */

export interface Act {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}

const BADGE: Record<Tone, { bg: string; fg: string }> = {
  bad: { bg: color.dangerSoft, fg: color.danger },
  good: { bg: color.paidSoft, fg: color.paid },
  plain: { bg: color.bg, fg: color.muted },
  wait: { bg: color.waitingSoft, fg: color.waiting },
};

/**
 * The top of the page: a mark, a name or an amount, where it stands, and
 * the few things done to it as round buttons. It lies on the page itself.
 */
export function Head({
  acts = [],
  badge,
  icon: Icon,
  name,
  picture,
  subtitle,
  title,
}: {
  acts?: readonly Act[];
  badge?: { text: string; tone: Tone } | undefined;
  icon?: LucideIcon;
  /** A person or thing whose initials stand for it. */
  name?: string;
  picture?: ReactNode;
  subtitle?: string | undefined;
  title: string;
}) {
  return (
    <View style={s.head}>
      {picture ??
        (Icon || name ? (
          <View style={s.mark}>
            {Icon ? (
              <Icon size={26} color={color.text} strokeWidth={1.8} />
            ) : (
              <Text style={s.markText}>{initials(name ?? "") || "#"}</Text>
            )}
          </View>
        ) : null)}
      <View style={s.headWords}>
        <Text style={s.title} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        {badge ? <Badge {...badge} /> : null}
      </View>
      {acts.length > 0 ? (
        <View style={s.acts}>
          {acts.map(({ icon, label, onPress }) => (
            <Tile key={label} icon={icon} label={label} onPress={onPress} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Where something stands, in a word on its own soft colour. */
export function Badge({ text, tone }: { text: string; tone: Tone }) {
  return (
    <View style={[s.badge, { backgroundColor: BADGE[tone].bg }]}>
      <View style={[s.badgeDot, { backgroundColor: BADGE[tone].fg }]} />
      <Text style={[s.badgeText, { color: BADGE[tone].fg }]}>{text}</Text>
    </View>
  );
}

/**
 * The slip of a sale or a payment: white from edge to edge, torn along the
 * top, with its parts one under another.
 */
export function Slip({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const count = Math.round(width / 15);
  const step = width / count;
  // One bite after another out of the top edge.
  const edge = `M0 0${Array.from(
    { length: count },
    () =>
      `h${String(step * 0.2)}a${String(step * 0.3)} ${String(step * 0.3)} 0 0 0 ${String(step * 0.6)} 0h${String(step * 0.2)}`,
  ).join("")}V9H0Z`;
  return (
    <View style={s.slip}>
      <Svg width={width} height={8} style={s.slipEdge}>
        <Path d={edge} fill={color.surface} />
      </Svg>
      <Ground.Provider value="card">
        <View style={s.slipIn}>{children}</View>
      </Ground.Provider>
    </View>
  );
}

/** A dashed line between two parts of a slip. */
export const Dashes = () => <View style={s.dashes} />;

/** Two or three figures side by side. */
export function Figures({
  items,
}: {
  items: readonly { label: string; tone?: Tone; value: string }[];
}) {
  const ground = useContext(Ground);
  return (
    <View style={[s.figures, ground === "white" && s.edged]}>
      {items.map(({ label, tone, value }, at) => (
        <View key={label} style={[s.figure, at > 0 && s.figureNext]}>
          <Text style={s.figureLabel} numberOfLines={1}>
            {label}
          </Text>
          <Text
            style={[
              s.figureValue,
              tone && tone !== "plain" && { color: BADGE[tone].fg },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export type Fact = readonly [label: string, value: null | string | undefined];

/** Named facts, each on a line; one with nothing to say is left out. */
export function Facts({ rows }: { rows: readonly Fact[] }) {
  const ground = useContext(Ground);
  const said = rows.filter((row): row is [string, string] => Boolean(row[1]));
  if (said.length === 0) return null;
  return (
    <View
      style={
        ground === "card" ? null : [s.facts, ground === "white" && s.edged]
      }
    >
      {said.map(([label, value]) => {
        // Long words get the whole width, under their name.
        const long = value.length > 30;
        // A figure stays on one line, and its name gives way to it.
        const short = value.length <= 16;
        return (
          <View key={label} style={[s.fact, long && s.factLong]}>
            <Text style={[s.factLabel, short && s.factGives]}>{label}</Text>
            <Text
              style={[
                s.factValue,
                short && s.factWhole,
                long && s.factValueLong,
              ]}
              selectable
            >
              {value}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** A heading over a part of the page: plain words on a slip, small capitals elsewhere. */
export function Heading({
  act,
  children,
}: {
  act?: { label: string; onPress: () => void };
  children: string;
}) {
  const ground = useContext(Ground);
  return ground === "card" ? (
    <Text style={s.slipTitle} accessibilityRole="header">
      {children}
    </Text>
  ) : (
    <ListTitle {...(act ? { act } : {})}>{children}</ListTitle>
  );
}

/** Words of their own on a card: a note, a message, what a problem means. */
export function Said({
  about,
  children,
}: {
  about?: string;
  children: string;
}) {
  const ground = useContext(Ground);
  return (
    <View
      style={ground === "card" ? null : [s.said, ground === "white" && s.edged]}
    >
      <Text style={s.saidText}>{children}</Text>
      {about ? <Text style={s.saidAbout}>{about}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  head: { alignItems: "center", gap: 14, paddingBottom: space.sm },
  mark: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.disc,
  },
  markText: { fontSize: 23, fontWeight: "600", color: color.text },
  headWords: { alignItems: "center", gap: 3, maxWidth: "100%" },
  title: {
    fontSize: 28,
    fontWeight: "700",
    lineHeight: 36,
    letterSpacing: -0.5,
    color: color.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: color.muted,
    textAlign: "center",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeDot: { width: 5, height: 5, borderRadius: 3 },
  badgeText: { fontSize: font.small, fontWeight: "500" },
  acts: {
    alignSelf: "stretch",
    flexDirection: "row",
    justifyContent: "center",
    gap: space.xs,
    marginTop: space.sm,
  },
  edged: { borderWidth: 1, borderColor: color.line },
  figures: {
    flexDirection: "row",
    paddingVertical: 14,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  figure: { flex: 1, minWidth: 0, gap: 3, paddingHorizontal: 14 },
  figureNext: { borderLeftWidth: 1, borderColor: color.line },
  figureValue: {
    height: 26,
    lineHeight: 26,
    fontSize: 16,
    fontWeight: "600",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  figureLabel: { fontSize: 12.5, color: color.muted },
  facts: {
    paddingVertical: 6,
    paddingHorizontal: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  fact: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    paddingVertical: 8,
  },
  factLong: { flexDirection: "column", alignItems: "stretch", gap: 2 },
  factLabel: { flexShrink: 0, fontSize: 14, color: color.muted },
  factValue: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "500",
    lineHeight: 20,
    color: color.text,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  factValueLong: { textAlign: "left" },
  factGives: { flexShrink: 1 },
  factWhole: { flexShrink: 0 },
  slip: { marginHorizontal: -space.lg, marginTop: space.sm },
  slipEdge: { marginBottom: -0.5 },
  slipIn: {
    gap: space.sm,
    paddingTop: space.lg,
    paddingBottom: space.xl,
    paddingHorizontal: space.lg,
    backgroundColor: color.surface,
  },
  slipTitle: {
    marginTop: space.xs,
    fontSize: 15.5,
    fontWeight: "500",
    lineHeight: 22,
    color: color.text,
  },
  dashes: {
    height: 0,
    marginVertical: space.sm,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderColor: color.edgeStrong,
  },
  said: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  saidText: { fontSize: font.body, lineHeight: 22, color: color.text },
  saidAbout: { fontSize: 13.5, color: color.muted },
});
