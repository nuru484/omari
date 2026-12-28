import {
  mayMakeStatement,
  Money,
  proofWord,
  statementNumber,
  type StatementView,
} from "@omari/core";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { dayWord, historyPeriods } from "../../lib/reports";
import { API_URL, manage, PAY_URL } from "../../lib/runtime";
import { Download, FileSpreadsheet } from "../../ui/icons";
import {
  Body,
  Button,
  Card,
  Empty,
  Loading,
  MoneyLine,
  Pills,
  Screen,
} from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

const FILES = {
  PDF: {
    ending: "pdf",
    mimeType: "application/pdf",
    // The paper is drawn by the web app.
    root: PAY_URL.replace(/\/pay$/, ""),
    UTI: "com.adobe.pdf",
  },
  XLSX: {
    ending: "xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    root: API_URL,
    UTI: "org.openxmlformats.spreadsheetml.sheet",
  },
} as const;

/**
 * The business statement for a bank or a lender: choose the days, read what
 * they come to, and send it as a PDF or an Excel file.
 */
export default function Statement() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const choices = historyPeriods(new Date().toISOString().slice(0, 10));
  const [chosen, setChosen] = useState("Last 3 months");
  const [branchId, setBranchId] = useState("");
  const [made, setMade] = useState<StatementView>();
  const [busy, setBusy] = useState<"MAKE" | "PDF" | "XLSX">();
  const branches = useRemote(() => manage.branches(id), id);
  const days = choices.find((one) => one.label === chosen) ?? choices[0];
  const back = () => {
    router.back();
  };

  if (!business) return <Loading kind="detail" label="Opening statements" />;
  if (!mayMakeStatement(business))
    return (
      <Screen title="Business statement" onBack={back}>
        <Empty text="This is not for your role." />
      </Screen>
    );

  async function run(what: "MAKE" | "PDF" | "XLSX", work: () => Promise<void>) {
    setBusy(what);
    try {
      await work();
    } catch (error) {
      toast(failureText(error), "error");
    } finally {
      setBusy(undefined);
    }
  }
  const make = () =>
    run("MAKE", async () => {
      if (!days) return;
      setMade(
        await manage.makeStatement(id, {
          ...(branchId ? { branchId } : {}),
          from: days.from,
          to: days.to,
        }),
      );
    });
  const take = (statement: StatementView, format: "PDF" | "XLSX") =>
    run(format, async () => {
      const { ending, mimeType, root, UTI } = FILES[format];
      const { path } = await manage.statementFile(id, statement.id, format);
      const file = await File.downloadFileAsync(
        `${root}${format === "XLSX" ? path.replace(/^\/api/, "") : path}`,
        new File(
          Paths.cache,
          `Statement ${statementNumber(statement.number)}.${ending}`,
        ),
        { idempotent: true },
      );
      await Sharing.shareAsync(file.uri, {
        dialogTitle: "Business statement",
        mimeType,
        UTI,
      });
    });
  /** Other days are another statement. */
  const choose = (set: (value: string) => void) => (value: string) => {
    set(value);
    setMade(undefined);
  };

  return (
    <Screen
      title="Business statement"
      onBack={back}
      footer={
        made ? (
          <>
            <Button
              icon={Download}
              label="Send the PDF"
              busy={busy === "PDF"}
              onPress={() => void take(made, "PDF")}
            />
            <Button
              icon={FileSpreadsheet}
              label="Send for Excel"
              tone="secondary"
              busy={busy === "XLSX"}
              onPress={() => void take(made, "XLSX")}
            />
          </>
        ) : (
          <Button
            label="Make the statement"
            busy={busy === "MAKE"}
            onPress={() => void make()}
          />
        )
      }
    >
      <Pills
        value={chosen}
        onChange={choose(setChosen)}
        options={choices.map(({ label }) => ({ label, value: label }))}
      />
      {(branches.data?.length ?? 0) > 1 ? (
        <Pills
          value={branchId}
          onChange={choose(setBranchId)}
          options={[
            { label: "All branches", value: "" },
            ...(branches.data ?? []).map((one) => ({
              label: one.name,
              value: one.id,
            })),
          ]}
        />
      ) : null}
      {made ? (
        <>
          <Card>
            <Body muted>Payments received</Body>
            <MoneyLine
              label={proofWord(true)}
              amount={cedis(made.summary.received.confirmed.amount)}
            />
            <MoneyLine
              label={proofWord(false)}
              amount={cedis(made.summary.received.recorded.amount)}
            />
          </Card>
          <Card>
            {(
              [
                ["Purchases", made.summary.purchases],
                ["Sales", made.summary.sales],
                ["Payments that failed", made.summary.failed],
                ["Returns", made.summary.returns],
                ["Expenses", made.summary.expenses],
              ] as const
            ).map(([label, sum]) => (
              <MoneyLine key={label} label={label} amount={cedis(sum.amount)} />
            ))}
          </Card>
          <Body muted>
            {`Number ${statementNumber(made.number)}, ${dayWord(made.from)} to ${dayWord(made.to)}. A lender can check it with Omari by this number.`}
          </Body>
        </>
      ) : (
        <Body muted>
          What you bought and sold, the payments you received and the ones that
          failed, in one paper a bank or a lender can check with Omari.
        </Body>
      )}
    </Screen>
  );
}
