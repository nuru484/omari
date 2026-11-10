import { localPhone } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { roleWord } from "../../lib/manage";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { Banner, Body, Button, Loading, Screen } from "../../ui/kit";
import {
  LoadProblem,
  useBusiness,
  useRemote,
  useStepUp,
} from "../../ui/manage";

/**
 * UI-SPEC 4.1 item 36: hand the business to a colleague. It needs a fresh
 * code, and Omari confirms it before anything changes.
 */
export default function TransferOwnership() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () =>
      (await manage.staff(id)).filter(
        (member) =>
          member.id !== business?.membershipId && member.status === "ACTIVE",
      ),
    id,
  );
  const [chosen, setChosen] = useState<null | string>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const stepUp = useStepUp();

  const request = () => {
    if (!chosen) {
      setFailure("Choose who the business goes to.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    stepUp
      .run(async () => {
        await manage.transferOwnership(id, chosen);
        setSent(true);
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Transfer ownership"
      onBack={() => {
        router.back();
      }}
      {...(sent || stepUp.prompt || !data?.length
        ? {}
        : {
            footer: (
              <Button label="Ask to transfer" busy={busy} onPress={request} />
            ),
          })}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {sent ? (
        <>
          <Banner tone="info" text="Your request has been sent to Omari." />
          <Body>
            Nothing changes yet. Omari checks the request with you before the
            business changes hands. Until then you are still the owner.
          </Body>
          <Button
            label="Cancel the request"
            tone="secondary"
            onPress={() => {
              manage.cancelTransfer(id).then(
                () => {
                  setSent(false);
                },
                (error: unknown) => {
                  setFailure(failureText(error));
                },
              );
            }}
          />
        </>
      ) : (
        (stepUp.prompt ??
        (data === null ? (
          problem ? null : (
            <Loading label="Finding your staff" />
          )
        ) : data.length === 0 ? (
          <Banner
            tone="info"
            text="There is nobody to hand the business to yet. Invite them as staff first."
          />
        ) : (
          <>
            <Body>
              The person you choose becomes the owner: they control payouts,
              branches and staff. You become a manager. Omari confirms this with
              you before it happens.
            </Body>
            <Choice
              label="Who should own the business?"
              options={data.map((member) => ({
                label: `${member.name ?? localPhone(member.phone)}, ${roleWord(member.role)}`,
                value: member.id,
              }))}
              value={chosen}
              onChange={setChosen}
            />
          </>
        )))
      )}
    </Screen>
  );
}
