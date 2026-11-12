import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { setupStep } from "../../lib/manage";
import { placeFor } from "../../lib/onboarding";
import {
  manage,
  refreshDevice,
  refreshMemberships,
  session,
  useDevice,
  useMemberships,
} from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { Banner, Body, Button, Field, Loading, Screen } from "../../ui/kit";
import { LoadProblem, useRemote } from "../../ui/manage";
import { ChoosePin } from "../../ui/pin";

/** Puts this phone forward for a branch (UI-SPEC 4.1 item 34, this phone's side). */
function RegisterPhone({ businessId }: { businessId: string }) {
  const { data, problem, reload } = useRemote(
    async () =>
      (await manage.branches(businessId)).filter(
        (branch) => branch.status === "OPEN",
      ),
    businessId,
  );
  const branches = data;
  const [picked, setPicked] = useState<null | string>(null);
  const [name, setName] = useState("Counter phone");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // With one branch there is nothing to choose.
  const branchId = picked ?? (branches?.length === 1 ? branches[0]?.id : null);

  const register = () => {
    if (!branchId) {
      setFailure("Choose the branch this phone will sell from.");
      return;
    }
    if (name.trim().length < 2) {
      setFailure("Give this phone a name, like Counter phone.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    manage
      .registerDevice(businessId, { branchId, name: name.trim() })
      .then(refreshDevice)
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Set up this phone"
      footer={<Button label="Use this phone" busy={busy} onPress={register} />}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      <Body>
        A phone sells for one branch. Its sales carry a short code, so you can
        tell which phone made each one.
      </Body>
      {branches === null ? (
        problem ? null : (
          <Body muted>Finding your branches.</Body>
        )
      ) : branches.length > 1 ? (
        <Choice
          label="Which branch is this phone for?"
          options={branches.map((branch) => ({
            label: branch.name,
            value: branch.id,
          }))}
          value={branchId ?? null}
          onChange={setPicked}
        />
      ) : null}
      <Field
        placeholder="Front counter phone"
        label="A name for this phone"
        value={name}
        onChangeText={setName}
        help="So you can pick it out in your list of phones."
        maxLength={60}
      />
    </Screen>
  );
}

/**
 * What stands between an approved member and the counter on this phone:
 * choosing a PIN, registering the phone, and waiting for it to be approved
 * (UI-SPEC 4.1, items 13 and 25).
 */
export default function Setup() {
  const memberships = useMemberships();
  const device = useDevice();
  const { businessId } = placeFor(memberships ?? []);
  const membership = memberships?.find(
    (candidate) => candidate.businessId === businessId,
  );
  if (!membership || device === undefined)
    return <Loading label="Opening your business" />;

  const step = setupStep(membership, device);
  if (step === "PIN")
    return (
      <Screen title="Choose your PIN">
        <ChoosePin
          submitLabel="Save PIN"
          onChosen={async (pin) => {
            await manage.setPin(membership.businessId, pin);
            await refreshMemberships();
          }}
        />
      </Screen>
    );
  if (step === "PHONE")
    return <RegisterPhone businessId={membership.businessId} />;
  return (
    <Screen
      title="Waiting for approval"
      subtitle={membership.name}
      onRefresh={refreshMemberships}
    >
      <Banner
        tone="info"
        text="This phone is waiting for the owner or a manager to approve it."
      />
      <Body>
        Ask them to open Phones in Omari and approve
        {device?.name ? ` "${device.name}"` : " this phone"}. Then pull down
        here.
      </Body>
      <Button
        label="Sign out"
        tone="text"
        onPress={() => {
          void session.signOut();
        }}
      />
    </Screen>
  );
}
