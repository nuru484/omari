"use client";

import { PageBody } from "@/components/page-skeletons";
import {
  type CollectionView,
  type MembershipView,
  type OwnPaymentAccountView,
  PAYMENT_PROVIDER_WORDS,
  type PaymentCredentials,
  type PaymentProviderName,
  zPaymentCredentials,
} from "@omari/core";
import { type ReactNode, type SubmitEvent, useId, useState } from "react";

import { Copyable } from "@/components/copyable";
import { FactList } from "@/components/business/detail";
import { EditActions, saved } from "@/components/edit-part";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
  useChooseOwnAccountMutation,
  useCollectionViewQuery,
  useRemoveOwnAccountMutation,
  useSaveOwnAccountMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  ConfirmButton,
  errorCode,
  ListState,
  StepUp,
  when,
} from "./shared";

const PROVIDERS: readonly PaymentProviderName[] = ["paystack", "hubtel"];

interface Asked {
  key: string;
  label: string;
  placeholder: string;
  secret?: true;
}
const FIELDS: Record<PaymentProviderName, readonly Asked[]> = {
  hubtel: [
    {
      key: "merchantAccount",
      label: "Merchant account number (POS Sales ID)",
      placeholder: "2017254",
    },
    { key: "clientId", label: "Client ID", placeholder: "abcdefgh" },
    {
      key: "clientSecret",
      label: "Client secret",
      placeholder: "Paste the client secret",
      secret: true,
    },
  ],
  paystack: [
    {
      key: "secretKey",
      label: "Secret key",
      placeholder: "sk_live_...",
      secret: true,
    },
  ],
};

/** Where an owner finds the keys, step by step. */
function Steps({
  provider,
  serverAddress,
}: {
  provider: PaymentProviderName;
  serverAddress: null | string;
}) {
  return (
    <ol className="type-body grid list-decimal gap-1.5 pl-5 text-muted-foreground">
      {provider === "paystack" ? (
        <>
          <li>Sign in to your Paystack dashboard and switch it to Live.</li>
          <li>Open Settings, then API Keys and Webhooks.</li>
          <li>Copy the secret key and paste it below.</li>
        </>
      ) : (
        <>
          <li>
            Ask Hubtel to turn on Direct Receive Money for your account
            {serverAddress ? (
              <>
                {" "}
                and to allow this server address:{" "}
                <Copyable text={serverAddress} />
              </>
            ) : (
              ", and to allow Omari's server address. Omari support gives it to you."
            )}
          </li>
          <li>Open your Hubtel dashboard and find your API keys.</li>
          <li>Copy the three details below.</li>
        </>
      )}
    </ol>
  );
}

/** A call that asks for a fresh code first, then goes on by itself. */
function useStepped() {
  const [again, setAgain] = useState<(() => void) | null>(null);
  const run = (
    call: () => Promise<{ error?: CallError }>,
    done: () => void,
  ) => {
    const go = () => {
      void call().then(({ error }) => {
        if (errorCode(error) === "STEP_UP_REQUIRED") setAgain(() => go);
        else if (!error) done();
      });
    };
    go();
  };
  return {
    prompt: again ? (
      <StepUp
        onClose={() => {
          setAgain(null);
        }}
        onConfirmed={() => {
          setAgain(null);
          again();
        }}
      />
    ) : null,
    run,
  };
}

const unlessCode = (error: CallError): CallError =>
  errorCode(error) === "STEP_UP_REQUIRED" ? undefined : error;

function KeysForm({
  businessId,
  onDone,
  provider,
  view,
}: {
  businessId: string;
  onDone: () => void;
  provider: PaymentProviderName;
  view: CollectionView;
}) {
  const id = useId();
  const [save, state] = useSaveOwnAccountMutation();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const stepped = useStepped();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const keys = zPaymentCredentials.safeParse({
      ...Object.fromEntries(
        FIELDS[provider].map(({ key }) => [key, typed[key] ?? ""]),
      ),
      provider,
    });
    setProblems(
      Object.fromEntries(
        (keys.error?.issues ?? []).map((issue) => [
          String(issue.path[0]),
          (typed[String(issue.path[0])] ?? "").trim() === ""
            ? "Fill this in."
            : `${issue.message}.`,
        ]),
      ),
    );
    if (!keys.success) return;
    const credentials: PaymentCredentials = keys.data;
    stepped.run(
      () => save({ businessId, keys: credentials }),
      () => {
        saved(`Your ${PAYMENT_PROVIDER_WORDS[provider]} account is added`);
        onDone();
      },
    );
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      {stepped.prompt}
      <Steps provider={provider} serverAddress={view.serverAddress} />
      {FIELDS[provider].map(({ key, label, placeholder, secret }) => {
        const props = {
          "aria-invalid": problems[key] ? true : undefined,
          autoComplete: "off",
          id: `${id}-${key}`,
          maxLength: 200,
          onChange: (event: { target: { value: string } }) => {
            const { value } = event.target;
            setTyped((now) => ({ ...now, [key]: value }));
          },
          placeholder,
          spellCheck: false,
          value: typed[key] ?? "",
        };
        return (
          <Field key={key} {...(problems[key] ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
            {secret ? <PasswordInput {...props} /> : <Input {...props} />}
            {problems[key] ? <FieldError>{problems[key]}</FieldError> : null}
          </Field>
        );
      })}
      <p className="type-help">
        We check the keys with {PAYMENT_PROVIDER_WORDS[provider]} before they
        are kept, and never show them again.
      </p>
      <EditActions
        busy={state.isLoading}
        error={unlessCode(state.error)}
        save="Check and save"
        onCancel={onDone}
      />
    </form>
  );
}

function Account({
  account,
  businessId,
  changes,
  others,
  provider,
  view,
}: {
  account: OwnPaymentAccountView | undefined;
  businessId: string;
  changes: boolean;
  /** Another account is there, so one must be chosen. */
  others: boolean;
  provider: PaymentProviderName;
  view: CollectionView;
}) {
  const [editing, setEditing] = useState(false);
  const [choose, choosing] = useChooseOwnAccountMutation();
  const [remove, removing] = useRemoveOwnAccountMutation();
  const stepped = useStepped();
  const name = PAYMENT_PROVIDER_WORDS[provider];
  const card = (badge: ReactNode, action: ReactNode, body: ReactNode) => (
    <section className="panel grid min-w-0 content-start gap-4">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 className="type-section-title flex flex-wrap items-center gap-2">
          {name}
          {badge}
        </h2>
        {action}
      </div>
      {body}
    </section>
  );
  if (editing)
    return card(
      null,
      null,
      <KeysForm
        businessId={businessId}
        provider={provider}
        view={view}
        onDone={() => {
          setEditing(false);
        }}
      />,
    );
  if (!account)
    return card(
      <Badge variant="secondary">Not added</Badge>,
      changes ? (
        <Button
          size="sm"
          onClick={() => {
            setEditing(true);
          }}
        >
          Add account
        </Button>
      ) : null,
      <p className="type-help">
        {provider === "paystack"
          ? "Paystack pays you into your bank account or wallet, by the settings of your Paystack account."
          : "Hubtel pays into your Hubtel balance, which you move to your bank or wallet from there."}
      </p>,
    );
  return card(
    <>
      <Badge variant={account.inUse ? "success" : "secondary"}>
        {account.inUse ? "In use" : "Not in use"}
      </Badge>
      {account.live ? null : <Badge variant="warning">Test keys</Badge>}
    </>,
    changes ? (
      <div className="flex flex-wrap gap-2">
        {others && !account.inUse ? (
          <Button
            size="sm"
            disabled={choosing.isLoading}
            onClick={() => {
              stepped.run(
                () => choose({ businessId, provider }),
                () => {
                  saved(`Payments now go to your ${name} account`);
                },
              );
            }}
          >
            Use this one
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setEditing(true);
          }}
        >
          Change keys
        </Button>
      </div>
    ) : null,
    <div className="grid gap-4">
      {stepped.prompt}
      <ChangeError error={unlessCode(choosing.error ?? removing.error)} />
      <FactList
        rows={[
          ["Key", `Ends in ${account.keyHint}`],
          ["Added", when(account.addedAt)],
        ]}
      />
      {account.webhookUrl ? (
        <div className="grid gap-1.5 border-t pt-4">
          <h3 className="type-field-label">For faster confirmation</h3>
          <p className="type-help">
            In Paystack, open Settings, then API Keys and Webhooks, and paste
            this as the webhook URL. Without it a payment still shows as Paid,
            up to a minute later. Leave it if another system already uses that
            box.
          </p>
          <Copyable text={account.webhookUrl} />
        </div>
      ) : null}
      {changes ? (
        <div>
          <ConfirmButton
            variant="destructive-outline"
            size="sm"
            title={`Remove your ${name} account?`}
            ask={
              account.inUse
                ? view.mode === "OWN"
                  ? "You cannot take mobile money until you add an account again. Cash still works."
                  : "New payments go through Omari again, to your payout wallet."
                : "The keys are deleted. The account you are using is not changed."
            }
            confirmLabel="Remove it"
            onConfirm={async () => {
              const { error } = await remove({ businessId, provider });
              if (errorCode(error) !== "STEP_UP_REQUIRED") return error;
              stepped.run(
                () => remove({ businessId, provider }),
                () => {
                  saved(`Your ${name} account is removed`);
                },
              );
              return undefined;
            }}
          >
            Remove account
          </ConfirmButton>
        </div>
      ) : null}
    </div>,
  );
}

/**
 * Whose account takes the shop's mobile money, and the shop's own accounts
 * at Paystack and Hubtel where Omari has moved it to them. The owner adds
 * the keys here, with no one at Omari in between.
 */
export function PaymentAccounts({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const found = useCollectionViewQuery(businessId);
  const view = found.data;
  if (!view)
    return (
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="payment-account" />}
      />
    );
  const inUse = view.accounts.find((one) => one.inUse);
  const own = view.mode !== "OMARI";
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Payment account</h1>
      {inUse ? (
        <Alert variant="success">
          <AlertTitle>
            Payments go to your own {PAYMENT_PROVIDER_WORDS[inUse.provider]}{" "}
            account
          </AlertTitle>
          <AlertDescription>
            Customers pay the same way as before. Your payouts come from{" "}
            {PAYMENT_PROVIDER_WORDS[inUse.provider]}, and you follow them there.
          </AlertDescription>
        </Alert>
      ) : view.mode === "OWN" ? (
        <Alert variant="warning">
          <AlertTitle>You cannot take mobile money yet</AlertTitle>
          <AlertDescription>
            Add your Paystack or Hubtel account below to start. Cash and credit
            work already.
          </AlertDescription>
        </Alert>
      ) : (
        <section className="panel flex flex-wrap items-center justify-between gap-4">
          <div className="grid min-w-0 flex-1 basis-72 gap-1.5">
            <h2 className="type-section-title flex flex-wrap items-center gap-2">
              {own
                ? "Omari asks you to add your own account"
                : "Omari takes your mobile money for you"}
              <Badge variant={own ? "warning" : "success"}>
                {own ? "Waiting for you" : "Working"}
              </Badge>
            </h2>
            <p className="type-body max-w-prose text-muted-foreground">
              {own
                ? "Add your Paystack or Hubtel account below. Until you do, payments go on as before, through Omari to your payout wallet."
                : "You need no Paystack or Hubtel account. What customers pay is sent on to your payout wallet."}
            </p>
          </div>
          <ButtonLink variant="outline" href={`/app/b/${businessId}/wallet`}>
            See your payout wallet
          </ButtonLink>
        </section>
      )}
      {own || view.accounts.length > 0 ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {PROVIDERS.map((provider) => (
            <Account
              key={provider}
              account={view.accounts.find((one) => one.provider === provider)}
              businessId={businessId}
              changes={own && me.standing === "OPEN"}
              others={view.accounts.length > 1 || !inUse}
              provider={provider}
              view={view}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
