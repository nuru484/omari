import { router } from "expo-router";

import { stateNotes, todayLines } from "../lib/reports";
import { manage } from "../lib/runtime";
import { Banner, Body, MoneyLine, Row, SectionTitle } from "./kit";
import { useRemote } from "./manage";

/**
 * UI-SPEC item 223: today on the phone's Home, for an owner or a manager.
 * It needs the internet, and says so without it: selling never waits on it.
 */
export function Today({ businessId }: { businessId: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const { data, problem } = useRemote(async () => {
    const day = { from: today, to: today };
    const [daily, stock, look] = await Promise.all([
      manage.report(businessId, "daily", day),
      manage.report(businessId, "stock", day),
      manage.report(businessId, "exceptions", {
        from: `${today.slice(0, 8)}01`,
        to: today,
      }),
    ]);
    return { lines: todayLines(daily, stock, look), state: daily.state };
  }, `${businessId}:${today}`);

  return (
    <>
      <SectionTitle>Today</SectionTitle>
      {problem ? (
        <Body muted>
          Today&apos;s figures show when this phone has internet. Pull down to
          try again.
        </Body>
      ) : data === null ? (
        <Body muted>Reading today&apos;s figures.</Body>
      ) : (
        <>
          {stateNotes("daily", data.state)
            .filter((note) => note.tone === "warning")
            .map((note) => (
              <Banner key={note.text} tone="warning" text={note.text} />
            ))}
          {data.lines.rows.map(([label, figure], at) => (
            <MoneyLine
              key={label}
              label={label}
              amount={figure}
              total={at === 0}
            />
          ))}
          {data.lines.attention.map((one) =>
            one.go ? (
              <Row
                key={one.text}
                title={one.text}
                onPress={() => {
                  router.push(
                    one.go === "stock" ? "/manage/stock" : "/manage/issues",
                  );
                }}
              />
            ) : (
              <Body key={one.text} muted>
                {one.text}
              </Body>
            ),
          )}
        </>
      )}
    </>
  );
}
