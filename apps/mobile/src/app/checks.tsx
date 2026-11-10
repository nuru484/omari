import { router } from "expo-router";
import { CircleCheck, CircleX } from "../ui/icons";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { cipherVersion, openDb } from "../lib/db/expo";
import { getMeta, setMeta } from "../lib/db/schema";
import { API_URL, APP_VERSION, refreshRelease } from "../lib/runtime";
import { type Check, coreChecks } from "../lib/selfcheck";
import { Body, Button, Card, Screen, SectionTitle } from "../ui/kit";
import { Text } from "../ui/text";
import { color, font, space } from "../ui/theme";

const failed = (name: string, error: unknown): Check => ({
  name,
  ok: false,
  detail: error instanceof Error ? error.message : String(error),
});

async function storeChecks(): Promise<Check[]> {
  try {
    const version = await cipherVersion();
    const db = await openDb();
    const stamp = String(Date.now());
    await db.tx(() => setMeta(db, "phone_check", stamp));
    const read = await getMeta(db, "phone_check");
    return [
      {
        name: "Local store is encrypted",
        ok: version !== null,
        detail: version ? `SQLCipher ${version}` : "SQLCipher missing",
      },
      {
        name: "Write and read back",
        ok: read === stamp,
        detail: read === stamp ? "ok" : `wrote ${stamp}, read ${String(read)}`,
      },
    ];
  } catch (error) {
    return [failed("Local store", error)];
  }
}

async function serverChecks(): Promise<Check[]> {
  const release = await refreshRelease();
  return [
    {
      name: "Server answers",
      ok: release.minimumAppVersion !== null,
      detail: release.minimumAppVersion
        ? `${API_URL}, minimum app ${release.minimumAppVersion}`
        : `No answer from ${API_URL || "(no address)"}`,
    },
  ];
}

const engine = () =>
  (globalThis as { HermesInternal?: unknown }).HermesInternal
    ? "Hermes"
    : "not Hermes";

type Groups = [string, Check[]][];

const allChecks = async (): Promise<Groups> => [
  ["Local store", await storeChecks()],
  [`Sale rules on ${engine()}`, coreChecks()],
  ["Server", await serverChecks()],
];

/** Proves on this phone what the test suite proves in Node (build plan 0.4, 0.7). */
export default function PhoneChecks() {
  const [groups, setGroups] = useState<Groups | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    void allChecks().then((result) => {
      if (current) setGroups(result);
    });
    return () => {
      current = false;
    };
  }, [round]);

  const all = groups?.flatMap(([, checks]) => checks) ?? [];
  const bad = all.filter((check) => !check.ok).length;
  return (
    <Screen
      title="Phone checks"
      subtitle={`Omari ${APP_VERSION}`}
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Run again"
          tone="secondary"
          busy={groups === null}
          onPress={() => {
            setGroups(null);
            setRound((n) => n + 1);
          }}
        />
      }
    >
      {groups === null ? (
        <Body muted>Checking this phone.</Body>
      ) : (
        <Body>
          {bad === 0
            ? `All ${String(all.length)} checks passed.`
            : `${String(bad)} of ${String(all.length)} checks failed.`}
        </Body>
      )}
      {groups?.map(([title, checks]) => (
        <View key={title} style={st.group}>
          <SectionTitle>{title}</SectionTitle>
          <Card>
            {checks.map((check) => (
              <View key={check.name} style={st.check}>
                {check.ok ? (
                  <CircleCheck size={20} color={color.paid} />
                ) : (
                  <CircleX size={20} color={color.danger} />
                )}
                <View style={st.checkText}>
                  <Text style={st.name}>
                    {check.ok ? "Passed" : "Failed"}: {check.name}
                  </Text>
                  <Text style={st.detail}>{check.detail}</Text>
                </View>
              </View>
            ))}
          </Card>
        </View>
      ))}
    </Screen>
  );
}

const st = StyleSheet.create({
  group: { gap: space.sm },
  check: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  checkText: { flex: 1, minWidth: 0 },
  name: { fontSize: font.body, fontWeight: "600", color: color.text },
  detail: { fontSize: font.small, lineHeight: 20, color: color.muted },
});
