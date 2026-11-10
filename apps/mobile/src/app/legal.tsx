import { legalBlocks, type LegalKind } from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";

import { formatDate } from "../lib/format";
import { onboarding } from "../lib/runtime";
import { Banner, Body, Loading, Screen, SectionTitle } from "../ui/kit";
import { LoadProblem, useRemote } from "../ui/manage";

const TITLES: Record<LegalKind, string> = {
  PRIVACY: "Privacy notice",
  TERMS: "Terms",
};

/**
 * The terms or the privacy notice in force, to read before agreeing
 * (UI-SPEC 4.1 item 21). The words come from the server, so the version a
 * person agrees to is the one they were shown.
 */
export default function LegalText() {
  const { kind: asked } = useLocalSearchParams<{ kind?: string }>();
  const kind: LegalKind = asked === "privacy" ? "PRIVACY" : "TERMS";
  const { data, problem, reload } = useRemote(
    async () => ({ document: await onboarding.legal(kind) }),
    kind,
  );
  const document = data?.document;
  return (
    <Screen
      title={TITLES[kind]}
      onBack={() => {
        router.back();
      }}
      {...(document
        ? {
            subtitle: `Version ${document.version}, ${formatDate(new Date(document.publishedAt))}`,
          }
        : {})}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Opening" />
      ) : !document ? (
        <Banner tone="info" text="This has not been published yet." />
      ) : (
        legalBlocks(document.body).map((block, index) =>
          block.type === "list" ? (
            block.items.map((item, at) => (
              <Body key={`${String(index)}-${String(at)}`}>{`• ${item}`}</Body>
            ))
          ) : block.type === "paragraph" ? (
            <Body key={index}>{block.text}</Body>
          ) : (
            <SectionTitle key={index}>{block.text}</SectionTitle>
          ),
        )
      )}
    </Screen>
  );
}
