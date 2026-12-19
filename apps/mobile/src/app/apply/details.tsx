import {
  BUSINESS_CATEGORIES,
  type BusinessCategory,
  type BusinessRegistration,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { categoryWord } from "../../lib/onboarding";
import { onboarding, useApplication } from "../../lib/runtime";
import { Choice, useSave } from "../../ui/apply";
import { Banner, Button, Field, Screen } from "../../ui/kit";

const CATEGORIES = BUSINESS_CATEGORIES.map((value) => ({
  label: categoryWord(value),
  value,
}));
const REGISTRATIONS: { label: string; value: BusinessRegistration }[] = [
  { label: "Registered, with a certificate and TIN", value: "REGISTERED" },
  { label: "Not registered", value: "INFORMAL" },
];

/** UI-SPEC 4.1 item 14: the details Omari verifies the business by. */
export default function BusinessDetails() {
  const view = useApplication();
  const [name, setName] = useState(view?.business.name ?? "");
  const [category, setCategory] = useState<BusinessCategory | null>(
    view?.business.category ?? null,
  );
  const [registration, setRegistration] = useState<BusinessRegistration | null>(
    view?.business.registration ?? null,
  );
  const [nameProblem, setNameProblem] = useState<string>();
  const { busy, failure, save, setFailure } = useSave();

  if (!view) return null;
  const submit = () => {
    const trimmed = name.trim();
    setNameProblem(
      trimmed.length < 2 ? "Enter the name of your business." : undefined,
    );
    if (trimmed.length < 2) return;
    if (!category || !registration) {
      setFailure("Choose what you sell and whether you are registered.");
      return;
    }
    const details = { category, name: trimmed, registration };
    void save(() => onboarding.saveDetails(view.business.id, details));
  };

  return (
    <Screen
      title="Business details"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Save" busy={busy} onPress={submit} />}
    >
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
        label="Is the business registered?"
        options={REGISTRATIONS}
        value={registration}
        onChange={setRegistration}
      />
    </Screen>
  );
}
