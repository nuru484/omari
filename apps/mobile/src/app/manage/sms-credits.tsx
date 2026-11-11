import {
  type SmsCreditEntryView,
  smsCreditMoved,
  smsCreditWord,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";

import { failureText } from "../../lib/auth-form";
import { formatDate } from "../../lib/format";
import { manage } from "../../lib/runtime";
import {
  Body,
  Button,
  Loading,
  MoneyLine,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

const count = (credits: string) =>
  credits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * UI-SPEC 4.2 item 203: the business's SMS credits and what happened to
 * them. Credits are bought on the web only (design 11.5, A7): the app
 * sells nothing digital, and on iOS it does not say where to buy.
 */
export default function SmsCredits() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [more, setMore] = useState<SmsCreditEntryView[]>([]);
  const [next, setNext] = useState<null | string>();
  const { data, problem, reload } = useRemote(async () => {
    setMore([]);
    setNext(undefined);
    return manage.smsCredits(id);
  }, id);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const rows = [...(data?.entries ?? []), ...more];
  const after = next === undefined ? data?.next : next;

  const loadMore = () => {
    if (!after) return;
    setLoading(true);
    setFailure(undefined);
    manage
      .smsCredits(id, after)
      .then(
        (page) => {
          setMore((held) => [...held, ...page.entries]);
          setNext(page.next);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setLoading(false);
      });
  };

  return (
    <Screen
      title="SMS credits"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Counting your credits" />
        )
      ) : (
        <>
          <MoneyLine
            total
            label="Credits you can use now"
            amount={count(data.available)}
          />
          {data.held === "0" ? null : (
            <MoneyLine
              label="Set aside for messages being sent"
              amount={count(data.held)}
            />
          )}
          <Body muted>
            {`One credit sends one part of one text message.${
              Platform.OS === "ios"
                ? ""
                : " Credits are bought in Omari on the web."
            }`}
          </Body>
          <SectionTitle>What happened to them</SectionTitle>
          {rows.length === 0 ? (
            <Body muted>Nothing yet.</Body>
          ) : (
            rows.map((entry) => (
              <MoneyLine
                key={entry.id}
                label={`${smsCreditWord(entry.type)}. ${formatDate(new Date(entry.at))}`}
                amount={`${count(entry.credits)} ${smsCreditMoved(entry.type)}`}
              />
            ))
          )}
          {failure ? <LoadProblem text={failure} onRetry={loadMore} /> : null}
          {after ? (
            <Button
              label="Older"
              tone="secondary"
              busy={loading}
              onPress={loadMore}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
