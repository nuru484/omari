import { can, mayMakeStatement, mayOpenReport, reportInfo } from "@omari/core";
import { router } from "expo-router";

import { PHONE_REPORTS } from "../../lib/reports";
import {
  Boxes,
  CalendarDays,
  FileCheck,
  FileSpreadsheet,
  HandCoins,
  ReceiptText,
} from "../../ui/icons";
import { Empty, Enter, Group, Loading, Row, Screen } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";

const ICONS = {
  credit: HandCoins,
  daily: CalendarDays,
  sales: ReceiptText,
  stock: Boxes,
};

/** UI-SPEC item 224: the reports this member may open on the phone. */
export default function Reports() {
  const business = useBusiness();
  if (!business) return <Loading label="Opening your reports" />;
  const open = PHONE_REPORTS.filter((name) => mayOpenReport(business, name));
  return (
    <Screen
      title="Reports"
      onBack={() => {
        router.back();
      }}
    >
      {open.length === 0 ? (
        <Empty text="There is no report for your role on the phone." />
      ) : (
        <Enter>
          <Group>
            {mayMakeStatement(business) ? (
              <Row
                icon={FileCheck}
                title="Business statement"
                detail="For a bank or a lender"
                onPress={() => {
                  router.push("/manage/statement");
                }}
              />
            ) : null}
            {can(business, "report.view_financial") ? (
              <Row
                icon={FileSpreadsheet}
                title="Sales history"
                onPress={() => {
                  router.push("/manage/history");
                }}
              />
            ) : null}
            {open.map((name) => (
              <Row
                key={name}
                icon={ICONS[name]}
                title={reportInfo(name).title}
                onPress={() => {
                  router.push(`/manage/report?name=${name}`);
                }}
              />
            ))}
          </Group>
        </Enter>
      )}
    </Screen>
  );
}
