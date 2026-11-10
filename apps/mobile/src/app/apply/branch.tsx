import { zDigitalAddress } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { onboarding, useApplication } from "../../lib/runtime";
import { useSave } from "../../ui/apply";
import { Banner, Button, Field, Screen } from "../../ui/kit";

/** UI-SPEC 4.1 item 15: where the business sells from. More branches come later. */
export default function FirstBranch() {
  const view = useApplication();
  const [name, setName] = useState(view?.branch?.name ?? "");
  const [location, setLocation] = useState(view?.branch?.location ?? "");
  const [address, setAddress] = useState(view?.branch?.digitalAddress ?? "");
  const [problems, setProblems] = useState<{
    address?: string;
    location?: string;
    name?: string;
  }>({});
  const { busy, failure, save } = useSave();

  const submit = () => {
    if (!view) return;
    const typed = address.trim();
    const parsed = typed === "" ? null : zDigitalAddress.safeParse(typed);
    const found = {
      ...(name.trim().length < 2
        ? { name: "Give this branch a name, like Main shop." }
        : {}),
      ...(location.trim().length < 2
        ? { location: "Say where it is, so we can find you." }
        : {}),
      ...(parsed && !parsed.success
        ? { address: "A digital address looks like GA-183-8164." }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    void save(() =>
      onboarding.saveBranch(view.business.id, {
        digitalAddress: parsed?.success ? parsed.data : null,
        location: location.trim(),
        name: name.trim(),
      }),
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
        error={problems.name}
        placeholder="Main shop"
        autoCapitalize="words"
        maxLength={120}
      />
      <Field
        label="Where is it?"
        value={location}
        onChangeText={setLocation}
        error={problems.location}
        help="The market, street or landmark, and the town."
        autoCapitalize="sentences"
        maxLength={200}
      />
      <Field
        label="GhanaPost digital address (if you have one)"
        value={address}
        onChangeText={setAddress}
        error={problems.address}
        placeholder="GA-183-8164"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={12}
      />
    </Screen>
  );
}
