"use client";

import {
  type MembershipView,
  PAYER_NETWORKS,
  type PayerNetwork,
  type SettlementAccountView,
  settlementWord,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { FactsSkeleton, Loading, PanelSkeleton } from "@/components/skeletons";
import { SelectField } from "@/components/ui/select-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import {
  useCancelWalletChangeMutation,
  useConfirmWalletChangeMutation,
  useRequestWalletChangeMutation,
  useWalletQuery,
} from "@/redux/business-api";

import {
  ChangeError,
  Confirm,
  errorCode,
  ListState,
  StepUp,
  when,
} from "./shared";

const NETWORK_WORDS: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};

const walletWords = (account: SettlementAccountView) =>
  `${NETWORK_WORDS[account.network]} ${account.wallet}`;

/** The form for a new wallet: its network and number, then the owner's own code if asked. */
function AskForChange({
  businessId,
  onDone,
}: {
  businessId: string;
  onDone: () => void;
}) {
  const id = useId();
  const [request, state] = useRequestWalletChangeMutation();
  const [network, setNetwork] = useState<PayerNetwork>("MTN");
  const [msisdn, setMsisdn] = useState("");
  const [problem, setProblem] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);

  const send = () => {
    void request({ businessId, msisdn, network }).then((result) => {
      // Changing where the money goes asks for a fresh code first.
      if (errorCode(result.error) === "STEP_UP_REQUIRED") setNeedsCode(true);
      else if (!result.error) onDone();
    });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (msisdn.replace(/\D/g, "").length < 9) {
      setProblem("Enter the wallet's number, such as 024 123 4567.");
      return;
    }
    setProblem(undefined);
    send();
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
      {needsCode ? (
        <StepUp
          onClose={() => {
            setNeedsCode(false);
          }}
          onConfirmed={() => {
            setNeedsCode(false);
            send();
          }}
        />
      ) : null}
      {errorCode(state.error) === "STEP_UP_REQUIRED" ? null : (
        <ChangeError error={state.error} />
      )}
      <Field className="min-w-0">
        <FieldLabel htmlFor={`${id}-network`}>Network</FieldLabel>
        <SelectField
          id={`${id}-network`}
          value={network}
          onChange={(next) => {
            setNetwork(next as PayerNetwork);
          }}
        >
          {PAYER_NETWORKS.map((option) => (
            <option key={option} value={option}>
              {NETWORK_WORDS[option]}
            </option>
          ))}
        </SelectField>
      </Field>
      <Field {...(problem ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-number`}>
          The new wallet's number
        </FieldLabel>
        <Input
          placeholder="024 123 4567"
          id={`${id}-number`}
          value={msisdn}
          inputMode="tel"
          autoComplete="off"
          maxLength={16}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            setMsisdn(event.target.value);
            if (problem) setProblem(undefined);
          }}
        />
        {problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <FieldDescription>
            We text a code to this number, so have that phone with you.
          </FieldDescription>
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Working" : "Send the code"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The code texted to the new wallet's number. */
function EnterCode({
  businessId,
  wallet,
}: {
  businessId: string;
  wallet: string;
}) {
  const [confirm, state] = useConfirmWalletChangeMutation();
  const [code, setCode] = useState("");
  const submit = (full: string) => {
    void confirm({ businessId, code: full }).then((result) => {
      if (result.error) setCode("");
    });
  };
  return (
    <div className="grid gap-3 sm:max-w-md">
      <ChangeError error={state.error} />
      <Field>
        <FieldLabel htmlFor="wallet-code">
          The code we texted to {wallet}
        </FieldLabel>
        <InputOTP
          id="wallet-code"
          maxLength={6}
          value={code}
          onChange={setCode}
          onComplete={submit}
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]*"
          disabled={state.isLoading}
        >
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <InputOTPSlot key={index} index={index} />
            ))}
          </InputOTPGroup>
        </InputOTP>
        <FieldDescription>
          It goes to the new wallet's phone, not yours. Omari will never ask for
          a mobile money PIN.
        </FieldDescription>
      </Field>
    </div>
  );
}

/**
 * UI-SPEC 4.4 item 151: where the business is paid out. The wallet in use,
 * masked, and the way to change it: the owner's own code, a code to the
 * new wallet, Omari's check, then a wait before payments move. A change
 * can be given up any time before it starts.
 */
export function WalletSettings({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const found = useWalletQuery(businessId);
  const [cancel] = useCancelWalletChangeMutation();
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const wallet = found.data;
  const pending = wallet?.pending;

  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="sr-only">Payout wallet</h1>
        <p className="type-help max-w-prose">
          Mobile money your customers pay through Omari is paid out to this
          wallet. Only the owner can see or change it.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton action>
              <FactsSkeleton rows={2} />
            </PanelSkeleton>
          </Loading>
        }
      />
      {wallet ? (
        <>
          <div className="grid gap-2">
            <h2 className="type-section-title">In use</h2>
            {wallet.active ? (
              <>
                <p className="text-2xl leading-tight font-bold">
                  {NETWORK_WORDS[wallet.active.network]}{" "}
                  <span className="whitespace-nowrap">
                    {wallet.active.wallet}
                  </span>
                </p>
                {wallet.active.accountName ? (
                  <p className="type-help [overflow-wrap:anywhere]">
                    The network's name for it: {wallet.active.accountName}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="type-body max-w-prose">
                No wallet is taking payouts yet, so this business cannot take
                mobile money. Cash and credit sales still work.
                {pending ? "" : " Add a wallet to start."}
              </p>
            )}
          </div>

          {wallet.last ? (
            <Alert variant="warning" folding={false}>
              <AlertTitle>
                The change to {walletWords(wallet.last)} was not accepted
              </AlertTitle>
              <AlertDescription>
                {wallet.last.reviewNote ?? "Omari gave no reason."}
              </AlertDescription>
            </Alert>
          ) : null}

          {pending ? (
            <div className="grid gap-3">
              <h2 className="type-section-title">A change on its way</h2>
              <p className="type-body [overflow-wrap:anywhere]">
                To {walletWords(pending)}
              </p>
              <div>
                <Badge variant="warning">
                  {settlementWord(pending.status)}
                </Badge>
              </div>
              {pending.status === "PENDING_CODE" ? (
                <EnterCode
                  businessId={businessId}
                  wallet={walletWords(pending)}
                />
              ) : (
                <p className="type-body max-w-prose">
                  {pending.status === "PENDING_REVIEW"
                    ? "Omari is checking it. Nothing changes until it is approved, and then only after a waiting period."
                    : `Approved. Payouts move to it on ${when(pending.activatesAt)}. Payments your customers have already started still go to the wallet in use.`}
                </p>
              )}
              <div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setCancelling(true);
                  }}
                >
                  Cancel this change
                </Button>
              </div>
            </div>
          ) : asking ? (
            <div className="grid gap-3">
              <h2 className="type-section-title">
                {wallet.active ? "Change the wallet" : "Add a wallet"}
              </h2>
              <AskForChange
                businessId={businessId}
                onDone={() => {
                  setAsking(false);
                }}
              />
            </div>
          ) : (
            <div className="grid gap-2">
              <div>
                <Button
                  onClick={() => {
                    setAsking(true);
                  }}
                >
                  {wallet.active ? "Change the wallet" : "Add a wallet"}
                </Button>
              </div>
              <p className="type-help max-w-prose">
                A change takes a code to your own number, a code to the new
                wallet, a check by Omari and a waiting period. Both wallets are
                told, so a change you did not ask for can be stopped.
              </p>
            </div>
          )}
          {cancelling && pending ? (
            <Confirm
              title="Cancel this wallet change?"
              confirmLabel="Cancel the change"
              onClose={() => {
                setCancelling(false);
              }}
              onConfirm={async () => (await cancel(businessId)).error}
            >
              Payouts stay with the wallet in use. You can ask for a change
              again at any time.
            </Confirm>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
