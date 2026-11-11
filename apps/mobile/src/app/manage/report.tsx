import { mayOpenReport, reportInfo, type ReportPeriod } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import {
  dayWord,
  isPhoneReport,
  periods,
  reportHtml,
  reportParts,
  stateNotes,
} from "../../lib/reports";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Empty,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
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

  if (!business) return <Loading label="Opening the report" />;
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
      subtitle={span}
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
      <Choice
        label="Days"
        value={chosen}
        onChange={setChosen}
        options={choices.map((one) => ({ label: one.label, value: one.label }))}
      />
      {(branches.data?.length ?? 0) > 1 ? (
        <Choice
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
        <Body muted>Reading the figures.</Body>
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
            <PartView key={part.title ?? String(at)} part={part} />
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

function PartView({ part }: { part: ReturnType<typeof reportParts>[number] }) {
  return (
    <>
      {part.title ? <SectionTitle>{part.title}</SectionTitle> : null}
      {part.rows.length === 0 && part.empty ? (
        <Empty text={part.empty} />
      ) : (
        part.rows.map(([label, figure]) => (
          <MoneyLine key={label} label={label} amount={figure} whole />
        ))
      )}
      {part.note ? <Body muted>{part.note}</Body> : null}
    </>
  );
}
