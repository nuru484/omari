import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { LucideIcon } from "./icons";
import { Group, initials, type Tone } from "./kit";
import { Text } from "./text";
import { color, font, raised, space } from "./theme";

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

/** The top of the page: a mark, a name or an amount, where it stands, and what can be done. */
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
              <Icon size={28} color={color.link} />
            ) : (
              <Text style={s.markText}>{initials(name ?? "") || "#"}</Text>
            )}
          </View>
        ) : null)}
      <View style={s.headWords}>
        <Text
          style={s.title}
          accessibilityRole="header"
          numberOfLines={3}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {title}
        </Text>
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        {badge ? (
          <View style={[s.badge, { backgroundColor: BADGE[badge.tone].bg }]}>
            <Text style={[s.badgeText, { color: BADGE[badge.tone].fg }]}>
              {badge.text}
            </Text>
          </View>
        ) : null}
      </View>
      {acts.length > 0 ? (
        <View style={s.acts}>
          {acts.map(({ icon: ActIcon, label, onPress }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={onPress}
              style={s.act}
            >
              {({ pressed }) => (
                <>
                  <View style={[s.actMark, pressed && s.actPressed]}>
                    <ActIcon size={21} color={color.link} />
                  </View>
                  <Text style={s.actText} numberOfLines={1}>
                    {label}
                  </Text>
                </>
              )}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Two or three figures side by side. */
export function Figures({
  items,
}: {
  items: readonly { label: string; tone?: Tone; value: string }[];
}) {
  return (
    <View style={s.figures}>
      {items.map(({ label, tone, value }, at) => (
        <View key={label} style={[s.figure, at > 0 && s.figureNext]}>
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
          <Text style={s.figureLabel} numberOfLines={2}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export type Fact = readonly [label: string, value: null | string | undefined];

/** Named facts, each on a line; one with nothing to say is left out. */
export function Facts({ rows }: { rows: readonly Fact[] }) {
  const said = rows.filter((row): row is [string, string] => Boolean(row[1]));
  if (said.length === 0) return null;
  return (
    <Group>
      {said.map(([label, value]) => {
        // Long words get the whole width, under their name.
        const long = value.length > 26;
        return (
          <View key={label} style={[s.fact, long && s.factLong]}>
            <Text style={s.factLabel}>{label}</Text>
            <Text style={[s.factValue, long && s.factValueLong]} selectable>
              {value}
            </Text>
          </View>
        );
      })}
    </Group>
  );
}

/** A heading over a part of the page, with the one thing done to it at its end. */
export function Heading({
  act,
  children,
}: {
  act?: { label: string; onPress: () => void };
  children: string;
}) {
  return (
    <View style={s.heading}>
      <Text style={s.headingText} accessibilityRole="header">
        {children}
      </Text>
      {act ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={act.onPress}
        >
          {({ pressed }) => (
            <Text style={[s.headingAct, pressed && { opacity: 0.6 }]}>
              {act.label}
            </Text>
          )}
        </Pressable>
      ) : null}
    </View>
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
  return (
    <View style={s.said}>
      <Text style={s.saidText}>{children}</Text>
      {about ? <Text style={s.saidAbout}>{about}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  head: {
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    borderRadius: 16,
    backgroundColor: color.surface,
    ...raised,
  },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  markText: { fontSize: 26, fontWeight: "700", color: color.link },
  headWords: { alignItems: "center", gap: 3, maxWidth: "100%" },
  title: {
    fontSize: 22,
    fontWeight: "700",
    lineHeight: 30,
    color: color.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: color.muted,
    textAlign: "center",
  },
  badge: {
    marginTop: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { fontSize: 13, fontWeight: "700" },
  acts: {
    alignSelf: "stretch",
    flexDirection: "row",
    justifyContent: "center",
    gap: space.sm,
    marginTop: space.xs,
  },
  act: { flex: 1, maxWidth: 92, alignItems: "center", gap: 6 },
  actMark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primarySoft,
  },
  actPressed: { backgroundColor: color.leaf },
  actText: { fontSize: 13, fontWeight: "600", color: color.text },
  figures: {
    flexDirection: "row",
    paddingVertical: space.lg,
    borderRadius: 12,
    backgroundColor: color.surface,
    ...raised,
  },
  figure: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: 2,
    paddingHorizontal: space.sm,
  },
  figureNext: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderColor: "#DCD7CB",
  },
  // One height, whatever size a long amount shrinks to: the names stay level.
  figureValue: {
    height: 28,
    lineHeight: 28,
    fontSize: 17,
    fontWeight: "700",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  figureLabel: { fontSize: 13, color: color.muted, textAlign: "center" },
  fact: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    marginLeft: space.lg,
    paddingVertical: 11,
    paddingRight: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#DCD7CB",
  },
  factLong: { flexDirection: "column", alignItems: "stretch", gap: 2 },
  factLabel: { flexShrink: 0, fontSize: font.small, color: color.muted },
  factValue: {
    flexShrink: 1,
    fontSize: font.body,
    fontWeight: "600",
    lineHeight: 22,
    color: color.text,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  factValueLong: { fontWeight: "500", textAlign: "left" },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    marginTop: space.sm,
    marginBottom: -space.xs,
    paddingHorizontal: space.xs,
  },
  headingText: {
    flexShrink: 1,
    fontSize: font.body,
    fontWeight: "700",
    color: color.text,
  },
  headingAct: { fontSize: font.small, fontWeight: "700", color: color.link },
  said: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: 12,
    backgroundColor: color.surface,
    ...raised,
  },
  saidText: { fontSize: font.body, lineHeight: 24, color: color.text },
  saidAbout: { fontSize: 13, color: color.muted },
});
