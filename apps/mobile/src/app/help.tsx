import {
  HELP_REPORT,
  HELP_TOPICS,
  type HelpTopic,
  localPhone,
} from "@omari/core";
import * as Linking from "expo-linking";
import { router } from "expo-router";

import { useRelease } from "../lib/runtime";
import { Body, Row, Screen, SectionTitle } from "../ui/kit";
import { toast } from "../ui/toast";

/**
 * UI-SPEC 4.10 item 259: the main tasks in short steps, and whom to call.
 * Everything here is in the app itself, so it reads with no internet; the
 * number to call is the one the API last gave.
 */
export default function Help() {
  const { supportPhone } = useRelease();
  return (
    <Screen
      title="Help"
      onBack={() => {
        router.back();
      }}
    >
      {HELP_TOPICS.map((topic) => (
        <Topic key={topic.id} topic={topic} />
      ))}

      <SectionTitle>Ask Omari</SectionTitle>
      {supportPhone ? (
        <Row
          title={`Call ${localPhone(supportPhone)}`}
          detail="Omari's help line"
          onPress={() => {
            Linking.openURL(`tel:${supportPhone}`).catch(() => {
              toast(
                `Call ${localPhone(supportPhone)} from your phone.`,
                "info",
              );
            });
          }}
        />
      ) : (
        <Body>Ask the person at Omari who set up your business.</Body>
      )}
      <Body muted>{HELP_REPORT}</Body>
    </Screen>
  );
}

function Topic({ topic }: { topic: HelpTopic }) {
  return (
    <>
      <SectionTitle>{topic.title}</SectionTitle>
      {topic.steps.map((step, at) => (
        <Body key={step}>
          {topic.ordered ? `${String(at + 1)}. ${step}` : step}
        </Body>
      ))}
    </>
  );
}
