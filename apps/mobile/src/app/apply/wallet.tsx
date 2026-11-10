import {
  localPhone,
  type OtpSent,
  PAYER_NETWORKS,
  type PayerNetwork,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText, phoneError } from "../../lib/auth-form";
import { networkWord } from "../../lib/onboarding";
import { onboarding, setApplication, useApplication } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { CodeStep, PhoneField } from "../../ui/auth";
import { Banner, Body, Button, Screen } from "../../ui/kit";

const NETWORKS = PAYER_NETWORKS.map((value) => ({
  label: networkWord(value),
  value,
}));

/**
 * UI-SPEC 4.1 items 19 and 20: the mobile money wallet payouts go to, then
 * the code texted to that wallet's number.
 */
export default function PayoutWallet() {
  const view = useApplication();
  const [network, setNetwork] = useState<null | PayerNetwork>(
    view?.wallet?.network ?? null,
  );
  const [msisdn, setMsisdn] = useState(
    view?.wallet ? localPhone(view.wallet.msisdn) : "",
  );
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  if (!view) return null;
  const businessId = view.business.id;

  const sendCode = async (): Promise<OtpSent> => {
    if (!network) throw new Error("no network chosen");
    const timing = await onboarding.setWallet(businessId, { msisdn, network });
    setApplication(await onboarding.view(businessId));
    return timing;
  };
  const submit = () => {
    const invalid = phoneError(msisdn);
    setProblem(invalid);
    if (invalid) return;
    if (!network) {
      setFailure("Choose the wallet's network.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    sendCode()
      .then(setSent, (error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Screen
      title="Payout wallet"
      onBack={() => {
        if (sent) setSent(null);
        else router.back();
      }}
      footer={
        sent ? undefined : (
          <Button label="Send code" busy={busy} onPress={submit} />
        )
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {sent ? (
        <CodeStep
          phone={msisdn}
          sent={sent}
          onCode={async (code) => {
            setApplication(await onboarding.verifyWallet(businessId, code));
            router.back();
          }}
          onResend={sendCode}
        />
      ) : (
        <>
          <Body>
            Money your customers pay by mobile money is paid out to this wallet.
            We text a code to the wallet&apos;s number to check it is yours.
          </Body>
          {view.wallet?.verified ? (
            <Banner
              tone="info"
              text={`${networkWord(view.wallet.network)} ${localPhone(view.wallet.msisdn)} is confirmed. Sending a code to another number replaces it.`}
            />
          ) : null}
          <Choice
            label="Network"
            options={NETWORKS}
            value={network}
            onChange={setNetwork}
          />
          <PhoneField
            value={msisdn}
            onChange={setMsisdn}
            onSubmit={submit}
            error={problem}
            help="The number of the wallet, not of the person filling this in."
          />
        </>
      )}
    </Screen>
  );
}
