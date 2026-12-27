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
  Row,
  Screen,
  SectionTitle,
  Group,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { MonthTexts } from "../../ui/month-texts";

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
  const { data, problem, reload } = useRemote(
    async () => {
      setMore([]);
      setNext(undefined);
      return manage.smsCredits(id);
    },
    id,
    { keep: "sms-credits" },
  );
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
      ground="grey"
      title="Texts to customers"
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
          <Loading label="Counting your texts" />
        )
      ) : (
        <>
          {data.month ? <MonthTexts month={data.month} /> : null}
          <MoneyLine
            total
            label="Texts you can send now"
            amount={count(data.available)}
          />
          {data.held === "0" ? null : (
            <MoneyLine
              label="Set aside for messages being sent"
              amount={count(data.held)}
            />
          )}
          <Body muted>
            {`A long message counts as two or more texts.${
              Platform.OS === "ios"
                ? ""
                : " More are bought in Omari on the web."
            }`}
          </Body>
          <SectionTitle>What happened to them</SectionTitle>
          {rows.length === 0 ? (
            <Body muted>Nothing yet.</Body>
          ) : (
            <Group>
              {rows.map((entry) => (
                <Row
                  key={entry.id}
                  title={smsCreditWord(entry.type)}
                  detail={formatDate(new Date(entry.at))}
                  end={`${count(entry.credits)} ${smsCreditMoved(entry.type)}`}
                />
              ))}
            </Group>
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
