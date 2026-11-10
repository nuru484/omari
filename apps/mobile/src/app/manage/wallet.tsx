import {
  type OtpSent,
  PAYER_NETWORKS,
  type PayerNetwork,
  type SettlementAccountView,
  settlementWord,
} from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText, phoneError } from "../../lib/auth-form";
import { formatDate, formatTime } from "../../lib/format";
import { networkWord } from "../../lib/onboarding";
import { manage } from "../../lib/runtime";
import { Choice } from "../../ui/apply";
import { CodeStep, PhoneField } from "../../ui/auth";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import {
  LoadProblem,
  useBusiness,
  useRemote,
  useStepUp,
} from "../../ui/manage";

const NETWORKS = PAYER_NETWORKS.map((value) => ({
  label: networkWord(value),
  value,
}));

const words = (account: SettlementAccountView) =>
  `${networkWord(account.network)} ${account.wallet}`;

const when = (iso: null | string) => {
  if (!iso) return "soon";
  const at = new Date(iso);
  return `${formatDate(at)} at ${formatTime(at)}`;
};

/**
 * UI-SPEC 4.4 items 125 and 126: where the business is paid out, and the
 * way to change it. The owner's own code first, then a code to the new
 * wallet; Omari checks it, and it waits before payouts move. A change can
 * be given up any time before it starts.
 */
export default function PayoutWallet() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const {
    data: wallet,
    problem,
    reload,
  } = useRemote(() => manage.wallet(id), id);
  const stepUp = useStepUp();
  const [asking, setAsking] = useState(false);
  const [network, setNetwork] = useState<null | PayerNetwork>(null);
  const [msisdn, setMsisdn] = useState("");
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [numberProblem, setNumberProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // For a screen opened with a code already out: when it was sent is not
  // known here, so nothing is promised about it.
  const [reopened] = useState<OtpSent>(() => ({
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    resendAt: new Date().toISOString(),
  }));

  const back = () => {
    router.back();
  };
  if (problem)
    return (
      <Screen title="Payout wallet" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (wallet === null) return <Loading label="Opening your wallet" />;
  const { active, last, pending } = wallet;

  const sendCode = async (): Promise<OtpSent> => {
    if (!network) throw new Error("no network chosen");
    return manage.requestWalletChange(id, { msisdn, network });
  };
  const ask = () => {
    const invalid = phoneError(msisdn);
    setNumberProblem(invalid);
    if (invalid) return;
    if (!network) {
      setFailure("Choose the wallet's network.");
      return;
    }
    setBusy(true);
    setFailure(undefined);
    stepUp
      .run(async () => {
        setSent(await sendCode());
        await reload();
      })
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  /**
   * A fresh code needs the whole number, which only the screen that asked
   * still holds: opened again later, it shows the number masked.
   */
  const resend = async (): Promise<OtpSent> => {
    if (!network || !msisdn)
      throw new Error("Cancel this change and ask for it again.");
    const timing = await sendCode();
    setSent(timing);
    return timing;
  };
  const giveUp = async () => {
    const sure = await confirm({
      title: "Cancel this wallet change?",
      body: "Payouts stay with the wallet in use. You can ask for a change again at any time.",
      confirm: "Cancel the change",
      cancel: "Keep it",
    });
    if (!sure) return;
    setFailure(undefined);
    manage
      .cancelWalletChange(id)
      .then(
        () => {
          setSent(null);
          setAsking(false);
          return reload();
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .catch(() => undefined);
  };

  return (
    <Screen
      title="Payout wallet"
      onBack={back}
      onRefresh={reload}
      {...(asking && !pending && !stepUp.prompt
        ? { footer: <Button label="Send code" busy={busy} onPress={ask} /> }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <SectionTitle>In use</SectionTitle>
      {active ? (
        <>
          <Body>{words(active)}</Body>
          {active.accountName ? (
            <Body
              muted
            >{`The network's name for it: ${active.accountName}`}</Body>
          ) : null}
        </>
      ) : (
        <Body>
          No wallet is taking payouts yet, so this business cannot take mobile
          money. Cash and credit sales still work.
        </Body>
      )}
      {last ? (
        <Banner
          tone="warning"
          text={`The change to ${words(last)} was not accepted. ${last.reviewNote ?? ""}`}
        />
      ) : null}

      {stepUp.prompt ??
        (pending ? (
          <>
            <SectionTitle>A change on its way</SectionTitle>
            <Body>{`To ${words(pending)}. ${settlementWord(pending.status)}.`}</Body>
            {pending.status === "PENDING_CODE" ? (
              <CodeStep
                phone={pending.wallet}
                sent={sent ?? reopened}
                onCode={async (code) => {
                  await manage.confirmWalletChange(id, code);
                  setSent(null);
                  setAsking(false);
                  await reload();
                }}
                onResend={resend}
              />
            ) : (
              <Body muted>
                {pending.status === "PENDING_REVIEW"
                  ? "Omari is checking it. Nothing changes until it is approved, and then only after a waiting period."
                  : `Approved. Payouts move to it on ${when(pending.activatesAt)}. Payments your customers have already started still go to the wallet in use.`}
              </Body>
            )}
            <Button
              label="Cancel this change"
              tone="text"
              onPress={() => {
                void giveUp();
              }}
            />
          </>
        ) : asking ? (
          <>
            <SectionTitle>
              {active ? "Change the wallet" : "Add a wallet"}
            </SectionTitle>
            <Body>
              We text a code to the new wallet&apos;s number, so have that phone
              with you. Omari then checks the change, and it waits before
              payouts move.
            </Body>
            <Choice
              label="Network"
              options={NETWORKS}
              value={network}
              onChange={setNetwork}
            />
            <PhoneField
              value={msisdn}
              onChange={setMsisdn}
              onSubmit={ask}
              error={numberProblem}
              help="The number of the wallet, not your own."
            />
            <Button
              label="Not now"
              tone="text"
              onPress={() => {
                setAsking(false);
              }}
            />
          </>
        ) : (
          <>
            <Button
              label={active ? "Change the wallet" : "Add a wallet"}
              tone="secondary"
              onPress={() => {
                setAsking(true);
              }}
            />
            <Body muted>
              A change takes a code to your own number, a code to the new
              wallet, a check by Omari and a waiting period. Both wallets are
              told, so a change you did not ask for can be stopped.
            </Body>
          </>
        ))}
    </Screen>
  );
}
