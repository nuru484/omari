import { localPhone, zMyName } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { roleWord } from "../lib/manage";
import {
  canUseBiometrics,
  chooseBiometrics,
  manage,
  prefersBiometrics,
  refreshMemberships,
  setUpBiometrics,
  usePerson,
  useShop,
} from "../lib/runtime";
import { Avatar } from "../ui/avatar";
import { Fingerprint, Lock } from "../ui/icons";
import { Button, Field, Group, ListTitle, Row, Screen } from "../ui/kit";
import { useBusiness } from "../ui/manage";
import { Text } from "../ui/text";
import { color, font, radius, space } from "../ui/theme";
import { toast } from "../ui/toast";

function Told({ rows }: { rows: readonly [string, string][] }) {
  return (
    <View style={s.card}>
      {rows.map(([label, value]) => (
        <View key={label} style={s.told}>
          <Text style={s.label}>{label}</Text>
          <Text style={s.value} selectable>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Unlocking with a finger or a face, for a phone that can. */
function Biometrics() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    void Promise.all([canUseBiometrics(), prefersBiometrics()]).then(
      ([able, chosen]) => {
        setCan(able);
        setOn(chosen);
      },
    );
  }, []);
  const turn = (next: boolean) => {
    (next ? setUpBiometrics() : chooseBiometrics(false).then(() => false)).then(
      (now) => {
        setOn(now);
        if (next && !now) toast("It was not recognised. Try again.", "error");
      },
      () => {
        toast("Could not change that. Try again.", "error");
      },
    );
  };
  return (
    <View style={s.switch}>
      <Fingerprint size={20} color={can ? color.link : color.hint} />
      <View style={s.words}>
        <Text style={s.switchTitle}>Fingerprint or face</Text>
        <Text style={s.label}>
          {can
            ? "Unlock Omari without your PIN"
            : "Add one in your phone's settings first"}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Unlock with fingerprint or face"
        disabled={!can}
        value={on}
        onValueChange={turn}
        trackColor={{ false: color.off, true: color.primary }}
        thumbColor={color.surface}
      />
    </View>
  );
}

/** The person signed in: who they are, how the phone is locked, and leaving. */
export default function Profile() {
  const person = usePerson();
  const me = useBusiness();
  const shop = useShop();
  const phone = person ? localPhone(person.phone) : "";
  const name = me?.myName ?? phone;
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = () => {
    if (!me) return;
    const read = zMyName.safeParse({ name: typed });
    if (!read.success) {
      setProblem("Enter your name.");
      return;
    }
    setBusy(true);
    manage
      .renameMyself(me.businessId, read.data.name)
      .then(async () => {
        await refreshMemberships();
        setEditing(false);
        toast("Saved.");
      })
      .catch((error: unknown) => {
        setProblem(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (editing)
    return (
      <Screen
        title="Your name"
        onBack={() => {
          setEditing(false);
        }}
        footer={<Button label="Save" busy={busy} onPress={save} />}
      >
        <Field
          label="Name"
          value={typed}
          onChangeText={(text) => {
            setTyped(text);
            setProblem(undefined);
          }}
          error={problem}
          placeholder="Ama Mensah"
          autoCapitalize="words"
          autoFocus
          maxLength={80}
        />
      </Screen>
    );

  return (
    <Screen
      quiet
      ground="grey"
      title="Your profile"
      onBack={() => {
        router.back();
      }}
    >
      <View style={s.head}>
        <View style={s.words}>
          <Text style={s.name} accessibilityRole="header">
            {name}
          </Text>
          <Text style={s.phone}>{phone}</Text>
        </View>
        <Avatar name={name} size={54} />
      </View>

      <ListTitle
        {...(me
          ? {
              act: {
                label: "Edit",
                onPress: () => {
                  setTyped(me.myName ?? "");
                  setProblem(undefined);
                  setEditing(true);
                },
              },
            }
          : {})}
      >
        Personal details
      </ListTitle>
      <Told
        rows={[
          ["Name", me?.myName ?? "Not added"],
          ["Phone number", phone],
        ]}
      />

      {me ? (
        <>
          <ListTitle>Where you work</ListTitle>
          <Told
            rows={[
              ["Business", me.name],
              ["Your role", roleWord(me.role)],
              ...(shop
                ? ([["This phone's branch", shop.branch]] as const)
                : []
              ).map(([label, value]): [string, string] => [label, value]),
            ]}
          />
          <ListTitle>Security</ListTitle>
          <Group>
            <Row
              icon={Lock}
              tint={color.link}
              title="Change your PIN"
              onPress={() => {
                router.push("/manage/pin");
              }}
            />
            <Biometrics />
          </Group>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          router.push("/account");
        }}
        style={({ pressed }) => [s.close, pressed && { opacity: 0.6 }]}
      >
        <Text style={s.closeText}>
          {me?.role === "OWNER"
            ? "Close business or account"
            : "Delete account"}
        </Text>
      </Pressable>
    </Screen>
  );
}

const s = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingBottom: space.sm,
  },
  words: { flex: 1, minWidth: 0, gap: 2 },
  name: {
    fontSize: 21,
    fontWeight: "700",
    lineHeight: 28,
    letterSpacing: -0.3,
    color: color.text,
  },
  phone: { fontSize: font.body, color: color.muted },
  card: {
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  told: { gap: 3 },
  label: { fontSize: font.small, lineHeight: 18, color: color.muted },
  value: { fontSize: font.body, fontWeight: "500", color: color.text },
  switch: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
  },
  switchTitle: { fontSize: font.body, color: color.text },
  close: { minHeight: 52, alignItems: "center", justifyContent: "center" },
  closeText: { fontSize: font.body, color: color.danger },
});
