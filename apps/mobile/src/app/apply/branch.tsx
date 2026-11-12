import { router } from "expo-router";
import { useState } from "react";

import { onboarding, useApplication } from "../../lib/runtime";
import { useSave } from "../../ui/apply";
import { Banner, Button, Field, Screen } from "../../ui/kit";
import { usePlace } from "../../ui/place";

/** UI-SPEC 4.1 item 15: where the business sells from. More branches come later. */
export default function FirstBranch() {
  const view = useApplication();
  const [name, setName] = useState(view?.branch?.name ?? "");
  const [problem, setProblem] = useState<string>();
  const place = usePlace(view?.branch);
  const { busy, failure, save } = useSave();

  const submit = () => {
    if (!view) return;
    const named = name.trim().length >= 2;
    setProblem(named ? undefined : "Give this branch a name, like Main shop.");
    const where = place.read();
    if (!named || !where) return;
    void save(() =>
      onboarding.saveBranch(view.business.id, { ...where, name: name.trim() }),
    );
  };

  return (
    <Screen
      title="Your first branch"
      onBack={() => {
        router.back();
      }}
      footer={<Button label="Save" busy={busy} onPress={submit} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Field
        label="Branch name"
        value={name}
        onChangeText={setName}
        error={problem}
        placeholder="Main shop"
        autoCapitalize="words"
        maxLength={120}
      />
      {place.fields}
    </Screen>
  );
}
