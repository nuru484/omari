import {
  BUSINESS_CATEGORIES,
  type BusinessCategory,
  localPhone,
  PAYER_NETWORKS,
  type PayerNetwork,
} from "@omari/core";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { categoryWord, networkWord } from "../../lib/onboarding";
import { onboarding, refreshMemberships, usePerson } from "../../lib/runtime";
import { Agree, Choice } from "../../ui/apply";
import { Banner, Body, Button, Field, Row, Screen } from "../../ui/kit";
import { LoadProblem, useRemote } from "../../ui/manage";

const CATEGORIES = BUSINESS_CATEGORIES.map((value) => ({
  label: categoryWord(value),
  value,
}));
const NETWORKS = PAYER_NETWORKS.map((value) => ({
  label: networkWord(value),
  value,
}));

/**
 * The whole of starting a business (design 7.2): its name, what it sells
 * and the network of the number just signed up with. Saved, the counter
 * opens; Omari's check of who the owner is comes within the days of grace.
 */
export function StartShop({
  above,
  below,
  onBack,
}: {
  above?: ReactNode;
  below?: ReactNode;
  onBack?: () => void;
}) {
  const person = usePerson();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<BusinessCategory | null>(null);
  const [network, setNetwork] = useState<null | PayerNetwork>(null);
  const [agreed, setAgreed] = useState(false);
  const [nameProblem, setNameProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // The terms in force: agreeing names this version (design 11.4).
  const terms = useRemote(
    async () => ({ version: (await onboarding.legal("TERMS"))?.version }),
    "terms",
  );
  const version = terms.data?.version;
  const number = person ? localPhone(person.phone) : "your number";

  const submit = () => {
    const trimmed = name.trim();
    setNameProblem(
      trimmed.length < 2 ? "Enter the name of your business." : undefined,
    );
    if (trimmed.length < 2) return;
    if (!category || !network) {
      setFailure(`Choose what you sell, and the network ${number} is on.`);
      return;
    }
    if (!version || !agreed) return;
    setBusy(true);
    setFailure(undefined);
    onboarding
      .start({ category, name: trimmed, network, termsVersion: version })
      // The counter opens by itself once the business is known here.
      .then(refreshMemberships)
      .catch((error: unknown) => {
        setFailure(failureText(error));
        // If the terms changed meanwhile, the new ones are agreed to afresh.
        setAgreed(false);
        void terms.reload();
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Your shop"
      subtitle="One minute, then you can sell"
      {...(onBack ? { onBack } : {})}
      footer={
        <Button
          label="Start selling"
          busy={busy}
          disabledReason={
            !version
              ? "The terms are not ready to read yet."
              : agreed
                ? undefined
                : "Agree to the terms first."
          }
          onPress={submit}
        />
      }
    >
      {above}
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Field
        placeholder="Adwoa's Provisions"
        label="Business name"
        value={name}
        onChangeText={setName}
        error={nameProblem}
        help="Customers see this name when they pay you."
        autoCapitalize="words"
        maxLength={120}
      />
      <Choice
        label="What do you sell?"
        options={CATEGORIES}
        value={category}
        onChange={setCategory}
      />
      <Choice
        label={`Which network is ${number} on?`}
        options={NETWORKS}
        value={network}
        onChange={setNetwork}
      />
      <Body muted>
        {`Mobile money from your customers is paid to ${number}. You can change the wallet later.`}
      </Body>
      {terms.problem ? (
        <LoadProblem text={terms.problem} onRetry={() => void terms.reload()} />
      ) : terms.data && !version ? (
        <Banner
          tone="warning"
          text="Omari's terms have not been published yet. You can start once they are."
        />
      ) : null}
      <Row
        title="Read the terms"
        {...(version ? { detail: `Version ${version}` } : {})}
        onPress={() => {
          router.push("/legal?kind=terms");
        }}
      />
      <Row
        title="Read the privacy notice"
        onPress={() => {
          router.push("/legal?kind=privacy");
        }}
      />
      <Agree
        checked={agreed}
        onChange={setAgreed}
        label="I have read and agree to Omari's terms and privacy notice."
      />
      <Body muted>
        Your free trial starts now. In the next few days, send your Ghana Card
        and a few details so Omari can verify your business.
      </Body>
      {below}
    </Screen>
  );
}

/** Starting again, beside a business Omari did not verify. */
export default function StartAgain() {
  return (
    <StartShop
      onBack={() => {
        router.back();
      }}
    />
  );
}
