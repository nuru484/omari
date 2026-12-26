import { type SmsMonthView, smsMonthWord } from "@omari/core";
import { StyleSheet, View } from "react-native";

import { formatDate } from "../lib/format";
import { Body, Card, SectionTitle } from "./kit";
import { color, space } from "./theme";

/** This month's texts from the plan: how many are left, and when the next come. */
export function MonthTexts({ month }: { month: SmsMonthView }) {
  const low = month.left * 10 <= month.allowance;
  return (
    <Card>
      <SectionTitle>{smsMonthWord(month)}</SectionTitle>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Texts left this month"
        accessibilityValue={{ max: month.allowance, min: 0, now: month.left }}
        style={s.track}
      >
        <View
          style={[
            s.left,
            {
              backgroundColor: low ? color.danger : color.primary,
              width:
                `${String((month.left / month.allowance) * 100)}%` as const,
            },
          ]}
        />
      </View>
      <Body muted>
        {`New ones arrive on ${formatDate(new Date(month.renewsOn))}, and what is left of these ends then.`}
      </Body>
    </Card>
  );
}

const s = StyleSheet.create({
  left: { borderRadius: 5, height: 10 },
  track: {
    backgroundColor: color.line,
    borderRadius: 5,
    height: 10,
    marginVertical: space.sm,
    overflow: "hidden",
  },
});
