import {
  BUSINESS_CATEGORIES,
  type BusinessCategory,
  type BusinessRegistration,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { categoryWord } from "../../lib/onboarding";
import {
  onboarding,
  refreshMemberships,
  useApplication,
} from "../../lib/runtime";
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

/**
 * UI-SPEC 4.1 item 14. The first save starts the application; opened with
 * `fresh`, it starts a new one beside an application that was not approved.
 */
export default function BusinessDetails() {
  const { fresh } = useLocalSearchParams<{ fresh?: string }>();
  const current = useApplication();
  const view = fresh ? null : current;
  const [name, setName] = useState(view?.business.name ?? "");
  const [category, setCategory] = useState<BusinessCategory | null>(
    view?.business.category ?? null,
  );
  const [registration, setRegistration] = useState<BusinessRegistration | null>(
    view?.business.registration ?? null,
  );
  const [nameProblem, setNameProblem] = useState<string>();
  const { busy, failure, save, setFailure } = useSave();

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
    void save(async () => {
      if (view) return onboarding.saveDetails(view.business.id, details);
      const businessId = await onboarding.start(details);
      await refreshMemberships();
      return onboarding.view(businessId);
    });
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
