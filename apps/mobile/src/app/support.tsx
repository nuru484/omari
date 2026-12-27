import {
  can,
  localPhone,
  newId,
  SUPPORT_TOPIC_WORDS,
  SUPPORT_TOPICS,
  type SupportRequestView,
  type SupportTopic,
  zSupportRequest,
} from "@omari/core";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../lib/auth-form";
import { formatDate } from "../lib/format";
import { manage, useRelease } from "../lib/runtime";
import { Info, Phone, TriangleAlert } from "../ui/icons";
import {
  Banner,
  Body,
  Button,
  Card,
  Field,
  Group,
  Pills,
  Row,
  Screen,
  SectionTitle,
} from "../ui/kit";
import { useBusiness, useRemote } from "../ui/manage";
import { toast } from "../ui/toast";

function Asked({ request }: { request: SupportRequestView }) {
  return (
    <Card>
      <Body muted>
        {`${SUPPORT_TOPIC_WORDS[request.topic]}, ${formatDate(new Date(request.createdAt))}`}
      </Body>
      <Body>{request.message}</Body>
      {request.reply ? (
        <Banner tone="info" text={`Omari: ${request.reply}`} />
      ) : (
        <Body muted>Waiting for an answer</Body>
      )}
    </Card>
  );
}

/**
 * One place for anything that is wrong: write to Omari and read the
 * answer, see payments that need a look, call, or read how things are done.
 */
export default function Support() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { supportPhone } = useRelease();
  const seesMoney = business !== null && can(business, "report.view_financial");
  const asked = useRemote(
    () => (id ? manage.supportRequests(id) : Promise.resolve([])),
    id,
    { keep: "support" },
  );
  const issues = useRemote(
    async () => (seesMoney ? (await manage.issues(id, "OPEN")).issues : []),
    `${id}|${String(seesMoney)}`,
    { keep: "support-issues" },
  );
  const [topic, setTopic] = useState<SupportTopic>("PAYMENT");
  const [message, setMessage] = useState("");
  const [requestId, setRequestId] = useState(newId);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const open = issues.data?.length ?? 0;

  const send = () => {
    const checked = zSupportRequest.safeParse({
      id: requestId,
      message,
      topic,
    });
    if (!checked.success) {
      setProblem(`${checked.error.issues[0]?.message ?? "Say what is wrong"}.`);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    manage
      .askSupport(id, checked.data)
      .then(async () => {
        setMessage("");
        setRequestId(newId());
        toast("Sent to Omari.");
        await asked.reload();
      })
      .catch((error: unknown) => {
        setProblem(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Support"
      onBack={() => {
        router.back();
      }}
      onRefresh={async () => {
        await Promise.all([asked.reload(), issues.reload()]);
      }}
    >
      {id ? (
        <>
          <Pills
            value={topic}
            onChange={setTopic}
            options={SUPPORT_TOPICS.map((value) => ({
              label: SUPPORT_TOPIC_WORDS[value],
              value,
            }))}
          />
          <Field
            hideLabel
            label="What is wrong?"
            placeholder="What is wrong?"
            value={message}
            onChangeText={setMessage}
            error={problem}
            multiline
            maxLength={1000}
          />
          <Button label="Send" busy={busy} onPress={send} />
        </>
      ) : null}
      <Group>
        {open > 0 ? (
          <Row
            icon={TriangleAlert}
            title={`${String(open)} ${open === 1 ? "payment" : "payments"} to look at`}
            onPress={() => {
              router.push("/manage/issues");
            }}
          />
        ) : null}
        {supportPhone ? (
          <Row
            icon={Phone}
            title={`Call ${localPhone(supportPhone)}`}
            onPress={() => {
              Linking.openURL(`tel:${supportPhone}`).catch(() => {
                toast(`Call ${localPhone(supportPhone)}.`, "info");
              });
            }}
          />
        ) : null}
        <Row
          icon={Info}
          title="How to use Omari"
          onPress={() => {
            router.push("/help");
          }}
        />
      </Group>
      {asked.data && asked.data.length > 0 ? (
        <>
          <SectionTitle>What you sent</SectionTitle>
          {asked.data.map((request) => (
            <Asked key={request.id} request={request} />
          ))}
        </>
      ) : null}
    </Screen>
  );
}
