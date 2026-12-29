import { can, localPhone } from "@omari/core";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { roleWord } from "../../lib/manage";
import { APP_VERSION, useLocal, usePerson } from "../../lib/runtime";
import { activeStaff } from "../../lib/staff";
import { Avatar } from "../../ui/avatar";
import { ChevronRight, LifeBuoy, LogOut } from "../../ui/icons";
import { Group, ListTitle, Row, Screen } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { MANAGE } from "../../ui/menu";
import { signOut } from "../../ui/sign-out";
import { Text } from "../../ui/text";
import { color, font, radius, space } from "../../ui/theme";

const PARTS = [
  { name: "Business", pages: ["Products", "Customers", "Staff", "Branches"] },
  {
    name: "Money",
    pages: ["Reports", "Expenses", "Customer invoices", "Payouts", "Offers"],
  },
];

/**
 * The person, then running the business, each line shown only to a role
 * that holds it, then help and the way out.
 */
export default function More() {
  const person = usePerson();
  const me = useBusiness();
  const phone = person ? localPhone(person.phone) : "";
  const name = useLocal(activeStaff)?.name ?? me?.myName ?? phone;
  const parts = PARTS.map((part) => ({
    ...part,
    pages: MANAGE.filter(
      (item) =>
        part.pages.includes(item.title) &&
        me !== null &&
        can(me, item.permission),
    ),
  })).filter((part) => part.pages.length > 0);
  return (
    <Screen title="More" ground="grey">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Your profile"
        onPress={() => {
          router.push("/profile");
        }}
        style={({ pressed }) => [s.me, pressed && { opacity: 0.7 }]}
      >
        <Avatar
          name={name}
          size={48}
          // Another member may be at the counter: the photo is the one signed in.
          photoUrl={name === me?.myName ? me.myPhotoUrl : null}
        />
        <View style={s.words}>
          <Text style={s.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={s.role}>
            {me ? `${roleWord(me.role)}, ${phone}` : phone}
          </Text>
        </View>
        <ChevronRight size={20} color={color.muted} />
      </Pressable>
      {parts.map((part) => (
        <View key={part.name} style={s.part}>
          <ListTitle>{part.name}</ListTitle>
          <Group>
            {part.pages.map((item) => (
              <Row
                key={item.title}
                icon={item.icon}
                tint={color.link}
                title={item.title}
                onPress={() => {
                  router.push(item.href);
                }}
              />
            ))}
          </Group>
        </View>
      ))}
      <View style={s.part}>
        <ListTitle>Help</ListTitle>
        <Group>
          <Row
            icon={LifeBuoy}
            tint={color.link}
            title="Support"
            onPress={() => {
              router.push("/support");
            }}
          />
        </Group>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void signOut();
        }}
        style={({ pressed }) => [s.out, pressed && { opacity: 0.6 }]}
      >
        <Text style={s.outText}>Sign out</Text>
        <LogOut size={17} color={color.danger} />
      </Pressable>
      <Text style={s.version}>{`v${APP_VERSION}`}</Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  me: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  words: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: font.section, fontWeight: "600", color: color.text },
  role: { fontSize: font.small, color: color.muted },
  part: { gap: space.md },
  out: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    minHeight: 48,
  },
  outText: { fontSize: font.body, color: color.danger },
  version: {
    marginTop: -space.md,
    fontSize: 12,
    color: color.hint,
    textAlign: "center",
  },
});
