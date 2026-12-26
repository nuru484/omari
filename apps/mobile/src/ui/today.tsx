import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { todayLines } from "../lib/reports";
import { manage } from "../lib/runtime";
import { Group, Hero, Row } from "./kit";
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
  const go = data?.lines.attention ?? [];
  const [total, ...rest] = data?.lines.rows ?? [];

  return (
    <>
      <Hero>
        <Text style={s.eyebrow}>Today</Text>
        {problem ? (
          <Text style={s.quiet}>
            Needs the internet. Pull down to try again.
          </Text>
        ) : !total ? (
          <View style={s.wait} accessibilityLabel="Reading today's figures">
            {(["58%", "34%", "88%", "76%"] as const).map((width, at) => (
              <View
                key={width}
                style={[s.ghost, { height: at === 0 ? 36 : 13, width }]}
              />
            ))}
          </View>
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
      {go.length > 0 ? (
        <Group>
          {go.map((one) => (
            <Row
              key={one.text}
              title={one.text}
              onPress={() => {
                router.push(
                  one.go === "stock" ? "/manage/stock?low=1" : "/manage/issues",
                );
              }}
            />
          ))}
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
    color: color.onDark,
  },
  amount: {
    marginTop: space.sm,
    fontSize: font.hero,
    fontWeight: "700",
    lineHeight: 46,
    color: color.onDark,
    fontVariant: ["tabular-nums"],
  },
  // As tall as the figures it waits for.
  wait: {
    minHeight: 150,
    justifyContent: "space-between",
    paddingTop: space.sm,
  },
  ghost: { borderRadius: 4, backgroundColor: "rgba(255,255,255,0.14)" },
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
    color: color.onDark,
    fontVariant: ["tabular-nums"],
  },
});
const s = heroText;
