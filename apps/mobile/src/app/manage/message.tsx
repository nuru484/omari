import { type CampaignView, campaignWord } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import { manage } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Facts, Figures, Heading, Said } from "../../ui/detail";
import { Banner, Body, Button, Loading, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const count = (n: number | string) =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const live = (campaign: CampaignView) =>
  campaign.status === "SCHEDULED" ||
  campaign.status === "SENDING" ||
  campaign.status === "PAUSED";
const at = (iso: string) => {
  const time = new Date(iso);
  return `${formatDate(time)}, ${formatTime(time)}`;
};

/**
 * UI-SPEC 4.7 item 202: one message and what became of it: sent,
 * delivered, failed, skipped, and who has stopped messages since. While
 * it is not over the screen asks again every few seconds.
 */
export default function Message() {
  const { id: campaignId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => manage.campaign(id, campaignId),
    `${id}|${campaignId}`,
    { keep: "message" },
  );
  const [changed, setChanged] = useState<CampaignView | null>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const campaign = changed?.id === campaignId ? changed : data;
  const going = campaign ? live(campaign) : false;
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => {
      setChanged(null);
      void reload();
    }, 5_000);
    return () => {
      clearInterval(timer);
    };
  }, [going, reload]);
  const back = () => {
    router.back();
  };

  if (!campaign)
    return (
      <Screen title="Message" onBack={back}>
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading label="Opening" />
        )}
      </Screen>
    );

  const act = (action: "cancel" | "pause" | "resume", said: string) => {
    setBusy(true);
    setFailure(undefined);
    manage
      .changeCampaign(id, campaignId, action)
      .then(
        (view) => {
          setChanged(view);
          toast(said);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const cancel = async () => {
    const sure = await confirm({
      title: "Cancel this message?",
      body: `${count(campaign.results.waiting)} still waiting will get nothing, and the credits set aside for them come back to you. Those already sent cannot be called back.`,
      confirm: "Cancel the message",
      cancel: "Keep sending",
    });
    if (sure) act("cancel", "The message is cancelled.");
  };
  const { results } = campaign;
  const skipped =
    results.skipped.consent + results.skipped.gone + results.skipped.cancelled;
  const manages = business?.status === "APPROVED" && going;

  return (
    <Screen
      ground="grey"
      title="Message"
      subtitle={campaignWord(campaign)}
      onBack={back}
      onRefresh={reload}
      {...(manages
        ? {
            footer: (
              <>
                {campaign.status === "PAUSED" ? (
                  <Button
                    label="Carry on"
                    busy={busy}
                    onPress={() => {
                      act("resume", "The message carries on.");
                    }}
                  />
                ) : (
                  <Button
                    label="Pause"
                    tone="secondary"
                    busy={busy}
                    onPress={() => {
                      act("pause", "The message is paused.");
                    }}
                  />
                )}
                <Button
                  label="Cancel the message"
                  tone="text"
                  onPress={() => {
                    void cancel();
                  }}
                />
              </>
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {campaign.heldByOmari ? (
        <Banner
          tone="danger"
          text="Omari has stopped your messages. Ask Support why."
        />
      ) : campaign.pausedFor === "NO_CREDITS" ? (
        <Banner
          tone="danger"
          text="It ran out of texts. Add more, then carry on."
        />
      ) : null}
      <Said about={`From ${campaign.sender}`}>
        {campaign.example ?? campaign.text}
      </Said>
      <Figures
        items={[
          { label: "Sent", value: count(campaign.sent) },
          {
            label: "Arrived",
            tone: "good",
            value: count(results.delivered),
          },
          {
            label: "Failed",
            tone: results.failed > 0 ? "bad" : "plain",
            value: count(results.failed),
          },
        ]}
      />
      <Heading>About it</Heading>
      <Facts
        rows={[
          ["Who it is for", campaign.audience],
          ["Customers chosen", count(campaign.recipients)],
          [
            "Still waiting",
            results.waiting > 0 ? count(results.waiting) : null,
          ],
          ["Not sent", skipped > 0 ? count(skipped) : null],
          [
            "Stopped offers since",
            results.optOuts > 0 ? count(results.optOuts) : null,
          ],
          [
            "Texts used",
            `${count(campaign.credits.used)} of ${count(campaign.credits.held)}`,
          ],
          [
            "Starts",
            campaign.status === "SCHEDULED" ? at(campaign.sendAt) : null,
          ],
          ["Made", at(campaign.createdAt)],
          ["By", campaign.by],
        ]}
      />
      {skipped > 0 ? (
        <Body muted>
          {`Not sent: ${[
            results.skipped.consent > 0
              ? `${count(results.skipped.consent)} had stopped messages before their turn`
              : null,
            results.skipped.gone > 0
              ? `${count(results.skipped.gone)} had asked to be forgotten`
              : null,
            results.skipped.cancelled > 0
              ? `${count(results.skipped.cancelled)} were waiting when it was cancelled`
              : null,
          ]
            .filter(Boolean)
            .join("; ")}. They used no credits.`}
        </Body>
      ) : null}
    </Screen>
  );
}
