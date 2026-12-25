import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { Banknote, PackageCheck, WifiOff, type LucideIcon } from "../ui/icons";
import { Button, Enter, Hero, Screen } from "../ui/kit";
import { Text } from "../ui/text";
import { color, font, radius, space } from "../ui/theme";

const PROMISES: { icon: LucideIcon; text: string; title: string }[] = [
  {
    icon: Banknote,
    text: "Take mobile money and cash, and see every sale in one place.",
    title: "Get paid",
  },
  {
    icon: PackageCheck,
    text: "Know what is in stock before it runs out.",
    title: "Know your stock",
  },
  {
    icon: WifiOff,
    text: "Keep selling when the network is down.",
    title: "Sell with no internet",
  },
];

/** UI-SPEC 4.1 item 6: what Omari does in three short lines, then the two ways in. */
export default function Welcome() {
  return (
    <Screen
      title="Omari"
      logo
      footer={
        <View style={{ gap: space.sm }}>
          <Button
            label="Create account"
            onPress={() => {
              router.push("/sign-up");
            }}
          />
          <Button
            label="Sign in"
            tone="secondary"
            onPress={() => {
              router.push("/sign-in");
            }}
          />
        </View>
      }
    >
      <Enter index={0}>
        <Hero>
          <Text style={s.headline}>
            Sell, <Text style={s.accent}>get paid</Text>, and keep the record.
          </Text>
          <Text style={s.lead}>
            For shops, stalls and pharmacies in Ghana. Your sales become a
            history a bank can trust.
          </Text>
        </Hero>
      </Enter>
      {PROMISES.map((promise, at) => (
        <Enter key={promise.title} index={at + 1} style={s.promise}>
          <View style={s.chip}>
            <promise.icon size={22} color={color.link} />
          </View>
          <View style={s.words}>
            <Text style={s.title}>{promise.title}</Text>
            <Text style={s.text}>{promise.text}</Text>
          </View>
        </Enter>
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  headline: {
    fontFamily: "display",
    fontSize: 28,
    fontWeight: "700",
    lineHeight: 34,
    color: color.onDark,
  },
  accent: { fontFamily: "display", fontWeight: "700", color: color.primary },
  lead: {
    fontSize: font.body,
    lineHeight: 23,
    color: "rgba(255,255,255,0.82)",
  },
  promise: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  chip: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.control,
    backgroundColor: color.leaf,
  },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: font.body, fontWeight: "700", color: color.text },
  text: { fontSize: font.body, lineHeight: 23, color: color.muted },
});
