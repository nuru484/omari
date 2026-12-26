import type { BranchView } from "@omari/core";

import Constants from "expo-constants";
import { useCallback, useEffect, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { placeFor } from "../../lib/onboarding";
import {
  manage,
  refreshDevice,
  refreshMemberships,
  session,
  sync,
  useDevice,
  useMemberships,
} from "../../lib/runtime";
import { Banner, Button, Group, Loading, Row, Screen } from "../../ui/kit";
import { ChoosePin } from "../../ui/pin";

/**
 * A PIN to lock the phone with, then its branch (design 7.3). With one branch nobody is asked
 * anything; with several, one tap. The phone names itself.
 */
export default function Setup() {
  const memberships = useMemberships();
  const device = useDevice();
  const { businessId } = placeFor(memberships ?? []);
  const me = memberships?.find((one) => one.businessId === businessId);
  const [branches, setBranches] = useState<BranchView[] | null>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const who = me?.myName;

  const use = useCallback(
    async (branchId: string) => {
      if (!businessId) return;
      setBusy(true);
      const model = Constants.deviceName ?? "Phone";
      const { status } = await manage.registerDevice(businessId, {
        branchId,
        name: (who ? `${who}, ${model}` : model).slice(0, 60),
      });
      if (status !== "ACTIVE") {
        // Removed before: it may be a lost phone, so an owner lets it back.
        setFailure(
          "This phone was removed. Ask the owner or a manager to approve it on the Omari website, under Phones.",
        );
        return;
      }
      await refreshDevice();
      // Its products come at once, not at the next opening.
      void sync();
    },
    [businessId, who],
  );
  const start = useCallback(() => {
    if (!businessId) return;
    manage
      .branches(businessId)
      .then(async (all) => {
        const open = all.filter((branch) => branch.status === "OPEN");
        const [only] = open;
        if (open.length === 1 && only) await use(only.id);
        else setBranches(open);
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [businessId, use]);
  const known = device !== undefined && me?.hasPin === true;
  useEffect(() => {
    if (known) start();
  }, [known, start]);

  if (me && !me.hasPin)
    return (
      <ChoosePin
        onChosen={async (pin) => {
          await manage.setPin(me.businessId, pin);
          await refreshMemberships();
        }}
      />
    );
  if (!failure && (branches === null || busy))
    return <Loading kind="mark" label="Opening your business" />;
  return (
    <Screen title={failure ? "Set up this phone" : "Which branch are you at?"}>
      {failure ? (
        <>
          <Banner tone="danger" text={failure} />
          <Button
            label="Try again"
            onPress={() => {
              setFailure(undefined);
              start();
            }}
          />
        </>
      ) : (
        <Group>
          {(branches ?? []).map((branch) => (
            <Row
              key={branch.id}
              title={branch.name}
              onPress={() => {
                use(branch.id)
                  .catch((error: unknown) => {
                    setFailure(failureText(error));
                  })
                  .finally(() => {
                    setBusy(false);
                  });
              }}
            />
          ))}
        </Group>
      )}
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
