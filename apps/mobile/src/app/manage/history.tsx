import { can } from "@omari/core";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { API_URL, manage } from "../../lib/runtime";
import { dayWord, historyPeriods } from "../../lib/reports";
import { Download } from "../../ui/icons";
import { Body, Button, Empty, Loading, Pills, Screen } from "../../ui/kit";
import { useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

/**
 * The sales history as an Excel file: every sale, item and payment of the
 * days chosen, to keep, or to send to a bank or an accountant.
 */
export default function History() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const choices = historyPeriods(new Date().toISOString().slice(0, 10));
  const [chosen, setChosen] = useState("Last 3 months");
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);
  const branches = useRemote(() => manage.branches(id), id);
  const days = choices.find((one) => one.label === chosen) ?? choices[0];
  const back = () => {
    router.back();
  };

  if (!business) return <Loading kind="detail" label="Opening the history" />;
  if (!can(business.role, "report.view_financial"))
    return (
      <Screen title="Sales history" onBack={back}>
        <Empty text="This is not for your role." />
      </Screen>
    );

  async function take() {
    if (!days) return;
    setBusy(true);
    try {
      const { path } = await manage.salesHistory(id, {
        ...(branchId ? { branchId } : {}),
        from: days.from,
        to: days.to,
      });
      const file = await File.downloadFileAsync(
        `${API_URL}/v1${path}`,
        new File(Paths.cache, `Sales history, ${chosen.toLowerCase()}.xlsx`),
        { idempotent: true },
      );
      await Sharing.shareAsync(file.uri, {
        dialogTitle: "Sales history",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        UTI: "org.openxmlformats.spreadsheetml.sheet",
      });
    } catch (error) {
      toast(failureText(error), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      title="Sales history"
      onBack={back}
      footer={
        <Button
          icon={Download}
          label="Get the Excel file"
          busy={busy}
          onPress={() => void take()}
        />
      }
    >
      <Pills
        value={chosen}
        onChange={setChosen}
        options={choices.map(({ label }) => ({ label, value: label }))}
      />
      {(branches.data?.length ?? 0) > 1 ? (
        <Pills
          value={branchId}
          onChange={setBranchId}
          options={[
            { label: "All branches", value: "" },
            ...(branches.data ?? []).map((one) => ({
              label: one.name,
              value: one.id,
            })),
          ]}
        />
      ) : null}
      <Body muted>
        {chosen === "Everything" || !days
          ? "Every sale, item and payment since you started."
          : `Every sale, item and payment from ${dayWord(days.from)} to ${dayWord(days.to)}.`}
      </Body>
    </Screen>
  );
}
