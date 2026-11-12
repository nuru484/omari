import { mayOpenReport, reportInfo } from "@omari/core";
import { router } from "expo-router";

import { PHONE_REPORTS } from "../../lib/reports";
import { Boxes, CalendarDays, HandCoins, ReceiptText } from "../../ui/icons";
import { Body, Empty, Enter, Group, Loading, Row, Screen } from "../../ui/kit";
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
        <Enter>
          <Group>
            {open.map((name) => (
              <Row
                key={name}
                icon={ICONS[name]}
                title={reportInfo(name).title}
                detail={reportInfo(name).about}
                onPress={() => {
                  router.push(`/manage/report?name=${name}`);
                }}
              />
            ))}
          </Group>
        </Enter>
      )}
      <Body muted>
        Payments, products, customers, profit, tax, staff and exceptions are in
        Omari on the web, where a report also downloads as a sheet.
      </Body>
    </Screen>
  );
}
