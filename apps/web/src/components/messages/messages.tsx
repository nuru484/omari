"use client";

import {
  can,
  type MembershipView,
  type ReceiptSettings,
  zSenderName,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState, when } from "@/components/business/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useReceiptSettingsQuery,
  useRequestSenderIdMutation,
  useSaveReceiptSettingsMutation,
  useSenderIdQuery,
} from "@/redux/messages-api";

import { CampaignList } from "./campaigns";

/** The name the business's messages come from, and asking for its own. */
function SenderName({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const found = useSenderIdQuery(businessId);
  const [ask, state] = useRequestSenderIdMutation();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const view = found.data;
  const waiting = view?.request?.status === "REQUESTED";
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = zSenderName.safeParse(typed);
    if (!name.success) {
      setProblem("Use 3 to 11 letters, digits or spaces, and not only digits.");
      return;
    }
    setProblem(undefined);
    void ask({ businessId, name: name.data }).then((result) => {
      if (!result.error) setTyped("");
    });
  };
  return (
    <section className="grid gap-4 sm:max-w-3xl">
      <div className="grid gap-1">
        <h2 className="type-section-title">Sender name</h2>
        <p className="type-help max-w-prose">
          The name your customers see a text message come from. Until you have
          your own, your messages come from Omari&apos;s shared name.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {view ? (
        <>
          <p className="type-body">
            Your messages come from{" "}
            <span className="type-identifier font-semibold">
              {view.inUse ?? view.shared}
            </span>
            {view.inUse ? "." : ", the shared name."}
          </p>
          {view.request ? (
            <div className="grid gap-0.5 rounded-control border bg-card p-4">
              <p className="type-body font-semibold">
                {waiting
                  ? `You asked for ${view.request.name}`
                  : `${view.request.name} was refused`}
              </p>
              <p className="type-help [overflow-wrap:anywhere]">
                {waiting
                  ? `Asked on ${when(view.request.at)}. Omari registers it with the networks first, which can take some days. Your messages keep going out in the meantime.`
                  : (view.request.reason ?? "No reason was given.")}
              </p>
            </div>
          ) : null}
          {waiting || me.status !== "APPROVED" ? null : (
            <form onSubmit={submit} noValidate className="grid gap-4">
              <ChangeError error={state.error} />
              <Field {...(problem ? { "data-invalid": true } : {})}>
                <FieldLabel htmlFor={`${id}-name`}>
                  {view.inUse
                    ? "Ask for another name"
                    : "Ask for your own name"}
                </FieldLabel>
                <Input
                  placeholder="Adwoas Shop"
                  id={`${id}-name`}
                  value={typed}
                  maxLength={11}
                  autoComplete="off"
                  autoCapitalize="words"
                  className="sm:max-w-xs"
                  aria-invalid={problem ? true : undefined}
                  aria-describedby={`${id}-help`}
                  onChange={(event) => {
                    setTyped(event.target.value);
                  }}
                />
                {problem ? <FieldError>{problem}</FieldError> : null}
                <FieldDescription id={`${id}-help`}>
                  At most 11 letters, digits or spaces, such as a short form of
                  your shop&apos;s name.
                </FieldDescription>
              </Field>
              <Button
                type="submit"
                className="sm:justify-self-start"
                disabled={state.isLoading}
              >
                {state.isLoading ? "Asking" : "Ask for this name"}
              </Button>
            </form>
          )}
        </>
      ) : null}
    </section>
  );
}

function ReceiptForm({
  businessId,
  saved,
}: {
  businessId: string;
  saved: ReceiptSettings;
}) {
  const id = useId();
  const [save, state] = useSaveReceiptSettingsMutation();
  const [sms, setSms] = useState(saved.sms);
  const [footer, setFooter] = useState(saved.footer ?? "");
  const [done, setDone] = useState(false);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDone(false);
    void save({ businessId, footer: footer.trim() || null, sms }).then(
      (result) => {
        if (!result.error) setDone(true);
      },
    );
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <ChangeError error={state.error} />
      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-sms`}
          className="mt-0.5"
          checked={sms}
          onCheckedChange={(on) => {
            setSms(on);
            setDone(false);
          }}
        />
        <Label htmlFor={`${id}-sms`} className="min-w-0">
          Text customers their receipt
        </Label>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-footer`}>
          A line at the foot of every receipt
        </FieldLabel>
        <Textarea
          placeholder="Thank you for shopping with us"
          id={`${id}-footer`}
          value={footer}
          rows={2}
          maxLength={160}
          aria-describedby={`${id}-footer-help`}
          onChange={(event) => {
            setFooter(event.target.value);
            setDone(false);
          }}
        />
        <FieldDescription id={`${id}-footer-help`}>
          Such as your returns rule or a thank you. Leave it empty for none.
        </FieldDescription>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving" : "Save"}
        </Button>
        {done ? (
          <p role="status" className="type-help">
            Saved.
          </p>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Receipts by SMS (design 7.19, UI-SPEC item 217): on or off, and the
 * line at the foot of each receipt. The owner's to change.
 */
function Receipts({ me }: { me: MembershipView }) {
  const found = useReceiptSettingsQuery(me.businessId);
  return (
    <section className="grid gap-4 sm:max-w-3xl">
      <div className="grid gap-1">
        <h2 className="type-section-title">Receipts</h2>
        <p className="type-help max-w-prose">
          Every sale has a receipt page you can share. With this on, a sale to a
          customer whose number you have also texts them the link, for one SMS
          credit. With no credits left the sale goes through, nothing is texted,
          and the sale says so.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {found.data ? (
        <ReceiptForm businessId={me.businessId} saved={found.data} />
      ) : null}
    </section>
  );
}

/**
 * Messages to customers (design 7.20, 7.21): what was sent, the credits
 * that pay for it, receipts and the name messages come from.
 */
export function Messages({ me }: { me: MembershipView }) {
  return (
    <div className="grid gap-8">
      <h1 className="sr-only">Messages</h1>
      <CampaignList me={me} />
      {can(me.role, "sms_credits.buy") ? (
        <p className="type-body">
          <Link
            href={`/app/b/${me.businessId}/texts`}
            className="font-semibold text-primary-strong underline underline-offset-4"
          >
            See how many texts you have, or buy more
          </Link>
        </p>
      ) : null}
      {me.status === "APPROVED" && can(me.role, "settings.business") ? (
        <Receipts me={me} />
      ) : null}
      <SenderName me={me} />
    </div>
  );
}
