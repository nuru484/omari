import { type CampaignRow, campaignWord } from "@omari/core";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate } from "../../lib/format";
import { manage } from "../../lib/runtime";
import { Empty, Button, Loading, Row, Screen, Group } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { MonthTexts } from "../../ui/month-texts";

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * UI-SPEC 4.7 item 198: the messages a business has sent its customers,
 * newest first, each with where it stands. Online only.
 */
export default function Messages() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [more, setMore] = useState<CampaignRow[]>([]);
  const [next, setNext] = useState<null | string>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { data, problem, reload } = useRemote(async () => {
    setMore([]);
    setNext(undefined);
    return manage.campaigns(id);
  }, id);
  const texts = useRemote(() => manage.smsCredits(id), id);
  const recount = texts.reload;
  // Coming back from a new message shows it.
  useFocusEffect(
    useCallback(() => {
      void reload();
      void recount();
    }, [recount, reload]),
  );
  const rows = [...(data?.campaigns ?? []), ...more];
  const after = next === undefined ? data?.next : next;
  const loadMore = () => {
    if (!after) return;
    setLoading(true);
    setFailure(undefined);
    manage
      .campaigns(id, after)
      .then(
        (page) => {
          setMore((held) => [...held, ...page.campaigns]);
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
      title="Offers"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
      {...(business?.status === "APPROVED"
        ? {
            footer: (
              <Button
                label="New message"
                onPress={() => {
                  router.push("/manage/message-new");
                }}
              />
            ),
          }
        : {})}
    >
      {texts.data?.month ? <MonthTexts month={texts.data.month} /> : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Finding your messages" />
        )
      ) : rows.length === 0 ? (
        <Empty text="No offers sent yet." />
      ) : (
        <Group>
          {rows.map((row) => (
            <Row
              key={row.id}
              title={row.text}
              detail={formatDate(new Date(row.sendAt))}
              end={`${count(row.sent)} sent`}
              endNote={campaignWord(row)}
              onPress={() => {
                router.push(`/manage/message?id=${row.id}`);
              }}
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
    </Screen>
  );
}
