"use client";

import { Skeleton } from "@/components/ui/skeleton";
import {
  can,
  type MembershipView,
  type OpenCharge,
  type OwnSmsView,
  type SenderIdView,
  SMS_PROVIDER_WORDS,
  SMS_PROVIDERS,
  type SmsProviderName,
  zOwnSmsInput,
  zSenderName,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { FactList } from "@/components/business/detail";
import {
  ChangeError,
  ConfirmButton,
  ListState,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { EditActions, EditPart, saved } from "@/components/edit-part";
import { FactsSkeleton, Loading, PanelSkeleton } from "@/components/skeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { SelectField } from "@/components/ui/select-field";
import { Switch } from "@/components/ui/switch";
import {
  useBuyOwnSmsMutation,
  useOwnSmsQuery,
  useRemoveOwnSmsMutation,
  useRequestSenderIdMutation,
  useSaveOwnSmsMutation,
  useSenderIdQuery,
  useSwitchOwnSmsMutation,
} from "@/redux/messages-api";

const costs = (pesewas: string) => pesewas !== "0";

/** Something asked for that is waiting to be paid. */
function ToPay({ charge, what }: { charge: OpenCharge; what: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-primary bg-primary-tint p-4">
      <div className="grid min-w-0 gap-0.5">
        <p className="type-body font-semibold [overflow-wrap:anywhere]">
          {what}
        </p>
        <p className="type-help">{money(charge.amount)}, paid once.</p>
      </div>
      <ButtonLink href={charge.payPath} prefetch={false}>
        Pay {money(charge.amount)}
      </ButtonLink>
    </div>
  );
}

function AskForName({
  businessId,
  onDone,
  view,
}: {
  businessId: string;
  onDone: () => void;
  view: SenderIdView;
}) {
  const id = useId();
  const [ask, state] = useRequestSenderIdMutation();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = zSenderName.safeParse(typed);
    if (!name.success) {
      setProblem("Use 3 to 11 letters, digits or spaces, and not only digits.");
      return;
    }
    setProblem(undefined);
    void ask({ businessId, name: name.data }).then((result) => {
      if (!result.data) return;
      if (!result.data.unpaid) saved(`You asked for ${name.data}`);
      onDone();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Field {...(problem ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-name`}>The name you want</FieldLabel>
        <Input
          placeholder="Adwoas Shop"
          id={`${id}-name`}
          value={typed}
          maxLength={11}
          autoComplete="off"
          autoCapitalize="words"
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        {problem ? <FieldError>{problem}</FieldError> : null}
        <FieldDescription>
          At most 11 letters, digits or spaces, such as a short form of your
          shop&apos;s name.
          {costs(view.fee)
            ? ` It costs ${money(view.fee)}, paid once. If the networks refuse it, you can ask for another without paying again.`
            : ""}
        </FieldDescription>
      </Field>
      <EditActions
        busy={state.isLoading}
        error={state.error}
        save={costs(view.fee) ? "Continue to payment" : "Ask for this name"}
        onCancel={onDone}
      />
    </form>
  );
}

/** The name the business's messages come from, and asking for its own. */
function SenderName({ me }: { me: MembershipView }) {
  const found = useSenderIdQuery(me.businessId);
  const view = found.data;
  if (!view)
    return (
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton action>
              <div className="grid gap-4">
                <Skeleton className="-mt-2 h-3 w-2/3 max-w-80" />
                <FactsSkeleton rows={1} />
              </div>
            </PanelSkeleton>
          </Loading>
        }
      />
    );
  const { request, unpaid } = view;
  const waiting = request?.status === "REQUESTED";
  return (
    <EditPart
      title="Sender name"
      help="The name customers see your texts come from. Until you have your own, they come from Omari's shared name."
      action={view.inUse ? "Ask for another" : "Get your own name"}
      editable={!waiting && me.status === "APPROVED"}
      view={
        <div className="grid gap-4">
          <FactList
            rows={[
              [
                "Your texts come from",
                <span key="name" className="type-identifier">
                  {view.inUse ?? `${view.shared} (shared)`}
                </span>,
              ],
              [
                "Your own name costs",
                view.inUse || waiting || !costs(view.fee)
                  ? null
                  : `${money(view.fee)}, once`,
              ],
            ]}
          />
          {me.status === "APPROVED" ? null : (
            <p className="type-help">
              You can ask for your own once your business is verified.
            </p>
          )}
          {unpaid ? (
            <ToPay charge={unpaid} what={`Pay to ask for ${unpaid.name}`} />
          ) : null}
          {request ? (
            <Alert
              variant={waiting ? "information" : "warning"}
              folding={false}
            >
              <AlertTitle>
                {waiting
                  ? `${request.name} is being registered`
                  : `${request.name} was refused`}
              </AlertTitle>
              <AlertDescription>
                {waiting
                  ? `Asked on ${when(request.at)}. The networks can take some days. Your texts keep going out in the meantime.`
                  : (request.reason ?? "No reason was given.")}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
      }
    >
      {(done) => (
        <AskForName businessId={me.businessId} view={view} onDone={done} />
      )}
    </EditPart>
  );
}

/** Each provider's keys, as its own dashboard names them. */
const KEYS: Record<
  SmsProviderName,
  { key: string; label: string; secret?: boolean }[]
> = {
  arkesel: [{ key: "apiKey", label: "API key", secret: true }],
  frog: [
    { key: "username", label: "Username" },
    { key: "apiKey", label: "API key", secret: true },
  ],
  hubtel: [
    { key: "clientId", label: "Client ID" },
    { key: "clientSecret", label: "Client secret", secret: true },
  ],
};

function AccountForm({
  businessId,
  onDone,
  view,
}: {
  businessId: string;
  onDone: () => void;
  view: OwnSmsView;
}) {
  const id = useId();
  const [save, state] = useSaveOwnSmsMutation();
  const [provider, setProvider] = useState<SmsProviderName>(
    view.account?.provider ?? "arkesel",
  );
  const [senderName, setSenderName] = useState(view.account?.senderName ?? "");
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const read = zOwnSmsInput.safeParse({
      credentials: {
        provider,
        ...Object.fromEntries(
          KEYS[provider].map(({ key }) => [key, keys[key] ?? ""]),
        ),
      },
      senderName,
    });
    if (!read.success) {
      setProblem(
        read.error.issues[0]?.path[0] === "senderName"
          ? "Enter the sender name registered with this provider: 3 to 11 letters, digits or spaces."
          : "Enter every key, as your provider's dashboard shows it.",
      );
      return;
    }
    setProblem(undefined);
    void save({ businessId, input: read.data }).then((result) => {
      if (result.error) return;
      saved("Your texts now go through your own account");
      onDone();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-provider`}>Provider</FieldLabel>
          <SelectField
            id={`${id}-provider`}
            value={provider}
            onChange={(next) => {
              setProvider(next as SmsProviderName);
              setKeys({});
            }}
          >
            {SMS_PROVIDERS.map((name) => (
              <option key={name} value={name}>
                {SMS_PROVIDER_WORDS[name]}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-sender`}>Sender name there</FieldLabel>
          <Input
            id={`${id}-sender`}
            value={senderName}
            maxLength={11}
            placeholder="Adwoas Shop"
            autoComplete="off"
            onChange={(event) => {
              setSenderName(event.target.value);
            }}
          />
        </Field>
        {KEYS[provider].map(({ key, label, secret }) => {
          const Box = secret ? PasswordInput : Input;
          return (
            <Field key={key}>
              <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
              <Box
                id={`${id}-${key}`}
                value={keys[key] ?? ""}
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
                placeholder={`From your ${SMS_PROVIDER_WORDS[provider]} dashboard`}
                onChange={(event) => {
                  const { value } = event.target;
                  setKeys((now) => ({ ...now, [key]: value }));
                }}
              />
            </Field>
          );
        })}
      </div>
      {problem ? <FieldError>{problem}</FieldError> : null}
      <p className="type-help">
        Kept locked and never shown again.
        {provider === "hubtel"
          ? " Hubtel gives us no way to test them first, so send yourself a message after saving."
          : " We check them with the provider before saving."}
      </p>
      <EditActions
        busy={state.isLoading}
        error={state.error}
        save="Save and use it"
        onCancel={onDone}
      />
    </form>
  );
}

/** What the account holds, in the provider's own words. */
function holds(account: NonNullable<OwnSmsView["account"]>): string {
  const { balance, problem, provider } = account;
  if (problem) return "Could not be read just now";
  if (!balance) return `See your ${SMS_PROVIDER_WORDS[provider]} dashboard`;
  return [
    balance.texts === null
      ? null
      : `${balance.texts.toLocaleString("en-GH")} texts`,
    balance.cash,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Sending through the business's own account at a provider. The owner's. */
function OwnAccount({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const found = useOwnSmsQuery(businessId);
  const [buy, buying] = useBuyOwnSmsMutation();
  const [change, changing] = useSwitchOwnSmsMutation();
  const [remove] = useRemoveOwnSmsMutation();
  const view = found.data;
  if (!view)
    return (
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton action>
              <div className="grid gap-4">
                <Skeleton className="-mt-2 h-3 w-2/3 max-w-80" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </PanelSkeleton>
          </Loading>
        }
      />
    );
  const { account, unpaid } = view;
  return (
    <EditPart
      title="Your own SMS account"
      help="If you already buy texts from Arkesel, Frog or Hubtel, send through that account. Your provider charges you, and none of your Omari texts are used."
      action={account ? "Change" : "Add your account"}
      editable={view.open && me.status === "APPROVED"}
      view={
        account ? (
          <div className="grid gap-4">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="own-sms" className="type-body font-medium">
                Send through this account
              </Label>
              <Switch
                id="own-sms"
                checked={account.enabled}
                disabled={changing.isLoading}
                onCheckedChange={(enabled) => {
                  void change({ businessId, enabled }).then((result) => {
                    if (!result.error)
                      saved(
                        enabled
                          ? "Your texts go through your own account"
                          : "Your texts go through Omari again",
                      );
                  });
                }}
              />
            </div>
            <FactList
              rows={[
                ["Provider", SMS_PROVIDER_WORDS[account.provider]],
                [
                  "Sender name",
                  <span key="sender" className="type-identifier">
                    {account.senderName}
                  </span>,
                ],
                ["Key", `Ends in ${account.keyHint}`],
                ["Left in the account", holds(account)],
              ]}
            />
            {account.problem ? (
              <Alert variant="warning">
                <AlertDescription>{account.problem}</AlertDescription>
              </Alert>
            ) : null}
            <ChangeError error={changing.error} />
            <div>
              <ConfirmButton
                variant="destructive-outline"
                size="sm"
                title="Remove this account?"
                ask="The keys are deleted, and your texts go through Omari again. You can add an account later without paying again."
                confirmLabel="Remove it"
                onConfirm={async () => (await remove(businessId)).error}
              >
                Remove account
              </ConfirmButton>
            </div>
          </div>
        ) : unpaid ? (
          <ToPay charge={unpaid} what="Pay to use your own SMS account" />
        ) : (
          <div className="grid gap-3">
            <div>
              <Badge variant="secondary">Not in use</Badge>
            </div>
            {me.status === "APPROVED" ? null : (
              <p className="type-help">
                You can add one once your business is verified.
              </p>
            )}
            {!view.open && me.status === "APPROVED" ? (
              <>
                <ChangeError error={buying.error} />
                <Button
                  className="justify-self-start"
                  disabled={buying.isLoading}
                  onClick={() => {
                    void buy(businessId).then((result) => {
                      const path = result.data?.unpaid?.payPath;
                      if (path) window.location.assign(path);
                    });
                  }}
                >
                  {buying.isLoading
                    ? "Opening the payment page"
                    : `Unlock it for ${money(view.fee)}`}
                </Button>
                <p className="type-help">Paid once, by mobile money.</p>
              </>
            ) : null}
          </div>
        )
      }
    >
      {(done) => (
        <AccountForm businessId={businessId} view={view} onDone={done} />
      )}
    </EditPart>
  );
}

/** How a business's texts go out: the name they carry, and whose account sends them. */
export function TextSettings({ me }: { me: MembershipView }) {
  return (
    <div className="grid gap-4">
      <h1 className="sr-only">Text messages</h1>
      <SenderName me={me} />
      {can(me, "settings.business") ? <OwnAccount me={me} /> : null}
    </div>
  );
}
