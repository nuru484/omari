import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { stateNotes, todayLines } from "../lib/reports";
import { manage } from "../lib/runtime";
import { Banner, Body, Group, Hero, Row } from "./kit";
import { useRemote } from "./manage";
import { Text } from "./text";
import { color, font, space } from "./theme";

/**
 * UI-SPEC item 223: today on the phone's Home, for an owner or a manager.
 * The day's total is the largest thing on the screen, and what was
 * confirmed and what was only recorded sit under it. It needs the
 * internet, and says so without it: selling never waits on it.
 */
export function Today({ businessId }: { businessId: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const { data, problem } = useRemote(async () => {
    const day = { from: today, to: today };
    const [daily, stock, look] = await Promise.all([
      manage.report(businessId, "daily", day),
      manage.report(businessId, "stock", day),
      manage.report(businessId, "exceptions", {
        from: `${today.slice(0, 8)}01`,
        to: today,
      }),
    ]);
    return { lines: todayLines(daily, stock, look), state: daily.state };
  }, `${businessId}:${today}`);
  const [total, ...rest] = data?.lines.rows ?? [];

  return (
    <>
      <Hero>
        <Text style={s.eyebrow}>Today</Text>
        {problem ? (
          <Text style={s.quiet}>
            Today&apos;s figures show when this phone has internet. Pull down to
            try again.
          </Text>
        ) : !total ? (
          <Text style={s.quiet}>Reading today&apos;s figures.</Text>
        ) : (
          <>
            <Text
              style={s.amount}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {total[1]}
            </Text>
            <Text style={s.quiet}>{total[0]}</Text>
            <View style={s.rest}>
              {rest.map(([label, figure]) => (
                <View key={label} style={s.line}>
                  <Text style={s.lineLabel}>{label}</Text>
                  <Text style={s.lineFigure}>{figure}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </Hero>
      {data
        ? stateNotes("daily", data.state)
            .filter((note) => note.tone === "warning")
            .map((note) => (
              <Banner key={note.text} tone="warning" text={note.text} />
            ))
        : null}
      {data && data.lines.attention.length > 0 ? (
        <Group>
          {data.lines.attention.map((one) =>
            one.go ? (
              <Row
                key={one.text}
                title={one.text}
                onPress={() => {
                  router.push(
                    one.go === "stock" ? "/manage/stock" : "/manage/issues",
                  );
                }}
              />
            ) : (
              <View key={one.text} style={s.note}>
                <Body muted>{one.text}</Body>
              </View>
            ),
          )}
        </Group>
      ) : null}
    </>
  );
}

const soft = "rgba(255,255,255,0.8)";
/** How figures are written on the hero surface; a report leads with the same. */
export const heroText = StyleSheet.create({
  eyebrow: {
    alignSelf: "flex-start",
    overflow: "hidden",
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
    fontSize: 13,
    fontWeight: "700",
    color: color.onPrimary,
  },
  amount: {
    marginTop: space.sm,
    fontFamily: "display",
    fontSize: font.hero,
    fontWeight: "700",
    lineHeight: 46,
    color: color.onPrimary,
    fontVariant: ["tabular-nums"],
  },
  quiet: { fontSize: font.small, lineHeight: 20, color: soft },
  rest: {
    marginTop: space.md,
    paddingTop: space.md,
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.28)",
  },
  line: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
  },
  lineLabel: { flex: 1, minWidth: 0, fontSize: font.small, color: soft },
  lineFigure: {
    flexShrink: 0,
    fontSize: font.body,
    fontWeight: "700",
    color: color.onPrimary,
    fontVariant: ["tabular-nums"],
  },
  note: { paddingHorizontal: space.lg, paddingVertical: space.md },
});
const s = heroText;
