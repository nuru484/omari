import { mayOpenReport, reportInfo, type ReportPeriod } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { failureText } from "../../lib/auth-form";
import {
  dayWord,
  isPhoneReport,
  periods,
  reportHtml,
  type ReportPart,
  reportParts,
  stateNotes,
} from "../../lib/reports";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Card,
  Empty,
  Enter,
  Hero,
  Loading,
  Screen,
  Skeleton,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { Text } from "../../ui/text";
import { color, font, space, touch } from "../../ui/theme";
import { heroText } from "../../ui/today";
import { toast } from "../../ui/toast";

/**
 * UI-SPEC items 225 to 228: the daily summary, sales, stock and credit,
 * for the days and the branch chosen. It says where its figures stand,
 * and prints or shares as a page after asking, which is put on record.
 */
export default function Report() {
  const { name = "" } = useLocalSearchParams<{ name?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const kind = isPhoneReport(name) ? name : "daily";
  const info = reportInfo(kind);
  const choices = periods(kind, new Date().toISOString().slice(0, 10));
  const [chosen, setChosen] = useState(
    kind === "daily" ? "Today" : "This month",
  );
  const [branchId, setBranchId] = useState("");
  const [taking, setTaking] = useState<"print" | "share">();
  const days = choices.find((one) => one.label === chosen) ?? choices[0];
  const period: ReportPeriod = {
    from: days?.from ?? "",
    to: days?.to ?? "",
    ...(branchId ? { branchId } : {}),
  };
  const key = `${id}:${kind}:${period.from}:${period.to}:${branchId}`;
  const branches = useRemote(() => manage.branches(id), id);
  // The figures are kept with the days they were read for: after a change
  // of days, the old ones are never shown under the new heading.
  const { data, problem, reload } = useRemote(
    async () => ({ key, report: await manage.report(id, kind, period) }),
    key,
  );
  const back = () => {
    router.back();
  };

  if (!business) return <Loading kind="detail" label="Opening the report" />;
  if (!mayOpenReport(business.role, kind))
    return (
      <Screen title={info.title} onBack={back}>
        <Empty text="This report is not for your role." />
      </Screen>
    );

  const report = data?.key === key ? data.report : null;
  const parts = report ? reportParts(kind, report) : [];
  const notes = report ? stateNotes(kind, report.state) : [];
  const span =
    period.from === period.to
      ? dayWord(period.from)
      : `${dayWord(period.from)} to ${dayWord(period.to)}`;
  const branch = branches.data?.find((one) => one.id === branchId);

  async function take(how: "print" | "share") {
    const sure = await confirm({
      title: how === "print" ? `Print ${info.title}?` : `Share ${info.title}?`,
      body: `${span}. It leaves Omari with your business's figures on it, and that is kept in the audit trail.`,
      confirm: how === "print" ? "Print" : "Share",
      cancel: "Close",
    });
    if (!sure) return;
    setTaking(how);
    try {
      await manage.reportTaken(id, kind, period);
      const html = reportHtml({
        business: `${business?.name ?? ""}${branch ? `, ${branch.name}` : ""}`,
        days: span,
        notes: notes.map((note) => note.text),
        parts,
        title: info.title,
      });
      if (how === "print") await Print.printAsync({ html });
      else {
        const { uri } = await Print.printToFileAsync({ html });
        await Sharing.shareAsync(uri, {
          dialogTitle: info.title,
          mimeType: "application/pdf",
          UTI: "com.adobe.pdf",
        });
      }
    } catch (error) {
      toast(failureText(error), "error");
    } finally {
      setTaking(undefined);
    }
  }

  return (
    <Screen
      title={info.title}
      subtitle={branch ? `${span}, ${branch.name}` : span}
      onBack={back}
      onRefresh={reload}
      footer={
        report ? (
          <Button
            label="Share as a PDF"
            busy={taking === "share"}
            onPress={() => void take("share")}
          />
        ) : undefined
      }
    >
      <Chips
        label="Days"
        value={chosen}
        onChange={setChosen}
        options={choices.map((one) => ({ label: one.label, value: one.label }))}
      />
      {(branches.data?.length ?? 0) > 1 ? (
        <Chips
          label="Branch"
          value={branchId}
          onChange={setBranchId}
          options={[
            { label: "All your branches", value: "" },
            ...(branches.data ?? []).map((one) => ({
              label: one.name,
              value: one.id,
            })),
          ]}
        />
      ) : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : report === null ? (
        <View accessibilityLabel="Reading the figures" style={s.waiting}>
          <Skeleton height={176} />
          <Skeleton height={132} />
          <Skeleton height={132} />
        </View>
      ) : (
        <>
          {notes.map((note) =>
            note.tone === "warning" ? (
              <Banner key={note.text} tone="warning" text={note.text} />
            ) : (
              <Body key={note.text} muted>
                {note.text}
              </Body>
            ),
          )}
          {parts.map((part, at) => (
            <Enter key={part.title ?? String(at)} index={at}>
              {at === 0 ? <Lead part={part} /> : <PartView part={part} />}
            </Enter>
          ))}
          <Button
            label="Print"
            tone="secondary"
            busy={taking === "print"}
            onPress={() => void take("print")}
          />
        </>
      )}
    </Screen>
  );
}

/** A choice of a few, side by side in one line that scrolls, so the figures stay in sight. */
function Chips({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  options: { label: string; value: string }[];
  value: string;
}) {
  return (
    <View style={s.chips}>
      <Text style={s.chipsLabel}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        contentContainerStyle={s.chipLine}
      >
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                onChange(option.value);
              }}
              style={[s.chip, on && s.chipOn]}
            >
              <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** What a report leads with: its first figure large, the rest of its headline under it. */
function Lead({ part }: { part: ReportPart }) {
  const [first, ...rest] = part.rows;
  if (!first) return null;
  return (
    <Hero>
      <Text style={heroText.quiet}>{first[0]}</Text>
      <Text
        style={heroText.amount}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        {first[1]}
      </Text>
      {rest.length > 0 ? (
        <View style={heroText.rest}>
          {rest.map(([label, figure]) => (
            <View key={label} style={heroText.line}>
              <Text style={heroText.lineLabel}>{label}</Text>
              <Text style={heroText.lineFigure}>{figure}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Hero>
  );
}

/** One part of a report on a surface of its own; rows that are compared each get a bar. */
function PartView({ part }: { part: ReportPart }) {
  const max = Math.max(0, ...(part.values ?? []));
  return (
    <Card>
      {part.title ? <Text style={s.title}>{part.title}</Text> : null}
      {part.rows.length === 0 && part.empty ? (
        <Body muted>{part.empty}</Body>
      ) : (
        part.rows.map(([label, figure], at) => {
          const value = part.values?.[at] ?? 0;
          return (
            <View key={`${label}:${String(at)}`} style={s.row}>
              <View style={s.words}>
                <Text style={s.label}>{label}</Text>
                <Text style={s.figure}>{figure}</Text>
              </View>
              {part.values ? (
                <View style={s.track}>
                  <View
                    style={[
                      s.bar,
                      {
                        width:
                          max > 0 && value > 0
                            ? `${String(Math.max(2, (value / max) * 100))}%`
                            : "0%",
                      },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          );
        })
      )}
      {part.note ? <Body muted>{part.note}</Body> : null}
    </Card>
  );
}

const s = StyleSheet.create({
  waiting: { gap: space.md },
  chips: { gap: space.sm },
  chipsLabel: { fontSize: font.small, fontWeight: "600", color: color.muted },
  chipLine: { gap: space.sm },
  chip: {
    justifyContent: "center",
    minHeight: touch,
    maxWidth: 260,
    paddingHorizontal: space.lg,
    borderRadius: touch / 2,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  chipOn: { borderColor: color.primary, backgroundColor: color.primary },
  chipText: { fontSize: font.body, fontWeight: "600", color: color.text },
  chipTextOn: { color: color.onPrimary },
  title: {
    fontFamily: "display",
    fontSize: font.section,
    fontWeight: "700",
    color: color.text,
  },
  row: { gap: space.sm },
  words: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
  },
  label: {
    flex: 1,
    minWidth: 0,
    fontSize: font.body,
    lineHeight: 22,
    color: color.text,
  },
  figure: {
    flexShrink: 0,
    fontSize: font.body,
    fontWeight: "700",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: color.primarySoft,
    overflow: "hidden",
  },
  bar: { height: 8, borderRadius: 4, backgroundColor: color.primary },
});
