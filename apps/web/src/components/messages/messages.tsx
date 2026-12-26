"use client";

import { dayWord } from "@/lib/day";
import {
  can,
  type MembershipView,
  newId,
  type ReceiptSettings,
  type SmsCreditEntryView,
  smsCreditMoved,
  smsCreditWord,
  type SmsMonthView,
  smsMonthWord,
  type SmsPackView,
  zSenderName,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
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
  useBuySmsCreditsMutation,
  useReceiptSettingsQuery,
  useRequestSenderIdMutation,
  useSaveReceiptSettingsMutation,
  useSenderIdQuery,
  useSmsCreditsQuery,
} from "@/redux/messages-api";

import { CampaignList } from "./campaigns";

const count = (credits: number | string) =>
  Number(credits).toLocaleString("en-GH");
const credits = (n: number | string) =>
  `${count(n)} ${Number(n) === 1 ? "credit" : "credits"}`;

/** What an entry did to what the business can use. */
const moved = (entry: SmsCreditEntryView) =>
  `${count(entry.credits)} ${smsCreditMoved(entry.type)}`;

/**
 * A pack and its Buy button. The purchase's id is made once for the page,
 * so pressing twice starts one purchase; it is paid on Omari's payment
 * page, by mobile money, and the credits arrive when the payment does.
 */
function Pack({
  businessId,
  buys,
  pack,
}: {
  businessId: string;
  buys: boolean;
  pack: SmsPackView;
}) {
  const [purchaseId] = useState(newId);
  const [buy, state] = useBuySmsCreditsMutation();
  const [leaving, setLeaving] = useState(false);
  return (
    <li className="flex flex-col gap-3 rounded-control border bg-card p-4">
      <div className="grid gap-0.5">
        <p className="type-body font-semibold [overflow-wrap:anywhere]">
          {pack.name}
        </p>
        <p className="type-body">
          {credits(pack.credits)} for {money(pack.price)}
        </p>
      </div>
      <ChangeError error={state.error} />
      {buys ? (
        <Button
          className="mt-auto sm:self-start"
          disabled={state.isLoading || leaving}
          onClick={() => {
            void buy({ businessId, id: purchaseId, packId: pack.id }).then(
              (result) => {
                if (!result.data) return;
                setLeaving(true);
                window.location.assign(result.data.payPath);
              },
            );
          }}
        >
          {state.isLoading || leaving ? "Opening the payment page" : "Buy"}
        </Button>
      ) : null}
    </li>
  );
}

function Credits({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const [after, setAfter] = useState<string>();
  const found = useSmsCreditsQuery({
    businessId,
    ...(after ? { after } : {}),
  });
  const view = found.data;
  const buys = me.status === "APPROVED" && can(me.role, "sms_credits.buy");
  return (
    <section className="grid gap-4 sm:max-w-3xl">
      <div className="grid gap-1">
        <h2 className="type-section-title">SMS credits</h2>
        <p className="type-help max-w-prose">
          One credit sends one part of one text message. A short message is one
          part; a long one is two or more. Credits are bought here, by mobile
          money, and cannot be turned back into money.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {view ? (
        <>
          {view.month ? <Month month={view.month} /> : null}
          <div className="grid gap-0.5">
            <p className="text-3xl font-semibold tabular-nums">
              {count(view.available)}
            </p>
            <p className="type-body">
              {Number(view.available) === 1 ? "credit" : "credits"} you can use
              now
              {view.month
                ? `: this month's, and ${count(String(Number(view.available) + Number(view.held) - view.month.left))} that do not end`
                : ""}
            </p>
            {view.held === "0" ? null : (
              <p className="type-help">
                {credits(view.held)} more set aside for messages that are being
                sent.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <h3 className="type-body font-semibold">Buy credits</h3>
            {view.packs.length === 0 ? (
              <p className="type-help">Nothing is on sale at the moment.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {view.packs.map((pack) => (
                  <Pack
                    key={pack.id}
                    businessId={businessId}
                    buys={buys}
                    pack={pack}
                  />
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-2">
            <h3 className="type-body font-semibold">What happened to them</h3>
            {view.entries.length === 0 ? (
              <p className="type-help">
                {after ? "Nothing older." : "Nothing yet."}
              </p>
            ) : (
              <ul className="grid gap-3">
                {view.entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b pb-3"
                  >
                    <div className="grid min-w-0 gap-0.5">
                      <p className="type-body font-semibold">
                        {smsCreditWord(entry.type)}
                      </p>
                      <p className="type-help">
                        {when(entry.at)}. {count(entry.availableAfter)} left to
                        use.
                      </p>
                      {entry.note ? (
                        <p className="type-help [overflow-wrap:anywhere]">
                          {entry.note}
                        </p>
                      ) : null}
                    </div>
                    <span className="type-body flex-none font-semibold tabular-nums">
                      {moved(entry)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Pager
              after={after}
              busy={found.isFetching}
              next={view.next}
              onPage={setAfter}
              words={{ first: "Newest first", more: "Older" }}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

/** This month's texts from the plan: how many are left, and when the next come. */
function Month({ month }: { month: SmsMonthView }) {
  return (
    <div className="grid gap-2 sm:max-w-md">
      <p className="type-body font-semibold">{smsMonthWord(month)}</p>
      <div
        role="meter"
        aria-label="Texts left this month"
        aria-valuemin={0}
        aria-valuemax={month.allowance}
        aria-valuenow={month.left}
        className="h-2.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="bar-stretch h-full rounded-full bg-primary"
          style={{
            width: `${String((month.left / month.allowance) * 100)}%`,
          }}
        />
      </div>
      <p className="type-help">
        They come with your plan and are used first.{" "}
        {count(String(month.allowance))} new ones arrive on{" "}
        {dayWord(month.renewsOn)}; what is left of these ends then. A long
        message counts as two or more.
      </p>
    </div>
  );
}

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
      <Credits me={me} />
      {me.status === "APPROVED" && can(me.role, "settings.business") ? (
        <Receipts me={me} />
      ) : null}
      <SenderName me={me} />
    </div>
  );
}
