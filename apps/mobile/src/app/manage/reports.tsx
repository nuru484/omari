import { mayOpenReport, reportInfo } from "@omari/core";
import { router } from "expo-router";

import { PHONE_REPORTS } from "../../lib/reports";
import { Body, Empty, Loading, Row, Screen } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";

/** UI-SPEC item 224: the reports this member may open on the phone. */
export default function Reports() {
  const business = useBusiness();
  if (!business) return <Loading label="Opening your reports" />;
  const open = PHONE_REPORTS.filter((name) =>
    mayOpenReport(business.role, name),
  );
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
        open.map((name) => (
          <Row
            key={name}
            title={reportInfo(name).title}
            detail={reportInfo(name).about}
            onPress={() => {
              router.push(`/manage/report?name=${name}`);
            }}
          />
        ))
      )}
      <Body muted>
        Payments, products, customers, profit, tax, staff and exceptions are in
        Omari on the web, where a report also downloads as a sheet.
      </Body>
    </Screen>
  );
}
