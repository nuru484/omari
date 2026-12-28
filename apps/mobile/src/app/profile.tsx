import { can, localPhone, type MembershipView, zMyProfile } from "@omari/core";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { keepLook, look, type Look } from "../lib/look";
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
import { confirm } from "../ui/confirm";
import { Camera, Fingerprint, Lock, Store } from "../ui/icons";
import {
  Banner,
  Button,
  Field,
  Group,
  ListTitle,
  Pills,
  Row,
  Screen,
} from "../ui/kit";
import { useBusiness } from "../ui/manage";
import { restart } from "../ui/ota";
import { PhotoSheet, PictureSheet } from "../ui/photo";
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

/** Light or dark. The app opens again to change, so it says so first. */
function Theme() {
  const choose = async (next: Look) => {
    if (next === look) return;
    const sure = await confirm({
      title: next === "dark" ? "Use the dark theme?" : "Use the light theme?",
      body: "Omari closes and opens again to change. Nothing you have recorded is lost.",
      confirm: "Change it",
    });
    if (!sure) return;
    try {
      await keepLook(next);
      await restart();
    } catch {
      toast("Could not change that. Try again.", "error");
    }
  };
  return (
    <Pills
      value={look}
      onChange={(next) => void choose(next)}
      options={[
        { label: "Light", value: "light" },
        { label: "Dark", value: "dark" },
      ]}
    />
  );
}

/** Their name, and their email where they have one. */
function Edit({ me, onDone }: { me: MembershipView; onDone: () => void }) {
  const [name, setName] = useState(me.myName ?? "");
  const [email, setEmail] = useState(me.myEmail ?? "");
  const [problems, setProblems] = useState<{ email?: string; name?: string }>(
    {},
  );
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const save = () => {
    const read = zMyProfile.safeParse({ email: email.trim() || null, name });
    if (!read.success) {
      const about = (field: string) =>
        read.error.issues.some((issue) => issue.path[0] === field);
      setProblems({
        ...(about("name") ? { name: "Enter your name." } : {}),
        ...(about("email")
          ? { email: "Enter an email address, such as ama@example.com." }
          : {}),
      });
      return;
    }
    setProblems({});
    setFailure(undefined);
    setBusy(true);
    manage
      .saveMyProfile(me.businessId, read.data)
      .then(async () => {
        await refreshMemberships();
        toast("Saved.");
        onDone();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Screen
      title="Personal details"
      onBack={onDone}
      footer={<Button label="Save changes" busy={busy} onPress={save} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        error={problems.name}
        placeholder="Ama Mensah"
        autoCapitalize="words"
        maxLength={80}
      />
      <Field
        label="Email, if you have one"
        value={email}
        onChangeText={setEmail}
        error={problems.email}
        placeholder="ama@example.com"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        maxLength={254}
      />
    </Screen>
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
  const [picturing, setPicturing] = useState(false);
  // Everyone else is named and pictured by whoever manages them.
  const mine = me !== null && can(me, "profile.edit");

  if (editing && me)
    return (
      <Edit
        me={me}
        onDone={() => {
          setEditing(false);
        }}
      />
    );

  const face = <Avatar name={name} photoUrl={me?.myPhotoUrl} size={64} />;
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
        {mine || me?.myPhotoUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              me.myPhotoUrl ? "See your photo" : "Add your photo"
            }
            hitSlop={8}
            onPress={() => {
              setPicturing(true);
            }}
            style={({ pressed }) => pressed && { opacity: 0.7 }}
          >
            {face}
            {mine ? (
              <View style={s.camera}>
                <Camera size={14} color={color.onPrimary} />
              </View>
            ) : null}
          </Pressable>
        ) : (
          face
        )}
      </View>
      {mine ? (
        <PhotoSheet
          round
          title="Your photo"
          open={picturing}
          path={me.myPhotoUrl}
          removeAsk="Your initials show in its place."
          onClose={() => {
            setPicturing(false);
          }}
          onSend={async (photo) => {
            await manage.setPhoto(me.businessId, photo);
            await refreshMemberships();
          }}
          onRemove={async () => {
            await manage.removePhoto(me.businessId);
            await refreshMemberships();
          }}
        />
      ) : me?.myPhotoUrl ? (
        <PictureSheet
          title="Your photo"
          open={picturing}
          path={me.myPhotoUrl}
          onClose={() => {
            setPicturing(false);
          }}
        />
      ) : null}

      <ListTitle
        {...(mine
          ? {
              act: {
                label: "Edit",
                onPress: () => {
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
          ...(mine
            ? ([["Email", me.myEmail ?? "Not added"]] as [string, string][])
            : []),
        ]}
      />

      {me ? (
        <>
          <ListTitle>Where you work</ListTitle>
          <Told
            rows={[
              ["Business", me.name],
              ["Your role", roleWord(me.role)],
              ...(shop ? ([["Branch", shop.branch]] as const) : []).map(
                ([label, value]): [string, string] => [label, value],
              ),
            ]}
          />
          <Group>
            <Row
              icon={Store}
              tint={color.link}
              title="Change branch"
              onPress={() => {
                router.push("/branch");
              }}
            />
          </Group>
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
      <ListTitle>Theme</ListTitle>
      <Theme />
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
  camera: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: color.bg,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
  },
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
