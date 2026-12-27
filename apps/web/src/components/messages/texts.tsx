"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  type MembershipView,
  newId,
  type SmsCreditEntryView,
  smsCreditMoved,
  smsCreditWord,
  type SmsMonthView,
  smsMonthWord,
  type SmsPackView,
} from "@omari/core";
import { Check } from "lucide-react";
import { useState } from "react";

import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import { dayWord } from "@/lib/day";
import { cn } from "@/lib/utils";
import {
  useBuySmsCreditsMutation,
  useSmsCreditsQuery,
} from "@/redux/messages-api";

const count = (credits: number | string) =>
  Number(credits).toLocaleString("en-GH");

/** What one text costs in a pack, such as "3p each". */
const each = (pack: SmsPackView) =>
  `${(Number(pack.price) / pack.credits).toLocaleString("en-GH", { maximumFractionDigits: 1 })} pesewas each`;

/** What an entry did to what the business can use. */
const moved = (entry: SmsCreditEntryView) =>
  `${count(entry.credits)} ${smsCreditMoved(entry.type)}`;

/**
 * Buying texts: choose a bundle, then pay for it on Omari's payment page.
 * The texts arrive when the payment does.
 */
function Buy({
  businessId,
  packs,
}: {
  businessId: string;
  packs: readonly SmsPackView[];
}) {
  const [chosen, setChosen] = useState(packs[0]?.id);
  // One purchase a bundle: pressing Pay twice starts it once.
  const [purchases] = useState(() => new Map<string, string>());
  const [buy, state] = useBuySmsCreditsMutation();
  const [leaving, setLeaving] = useState(false);
  const pack = packs.find((one) => one.id === chosen);
  const pay = () => {
    if (!pack) return;
    const id = purchases.get(pack.id) ?? newId();
    purchases.set(pack.id, id);
    void buy({ businessId, id, packId: pack.id }).then((result) => {
      if (!result.data) return;
      setLeaving(true);
      window.location.assign(result.data.payPath);
    });
  };
  return (
    <div className="grid gap-4">
      <div
        role="radiogroup"
        aria-label="Bundle"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {packs.map((one) => {
          const on = one.id === chosen;
          return (
            <label
              key={one.id}
              className={cn(
                "relative grid cursor-pointer gap-1 rounded-control border-2 bg-card p-4 pr-12 transition-surface has-focus-visible:ring-2 has-focus-visible:ring-ring",
                on
                  ? "border-primary bg-primary-tint"
                  : "border-border hover:border-border-strong",
              )}
            >
              <input
                type="radio"
                name="pack"
                className="sr-only"
                checked={on}
                onChange={() => {
                  setChosen(one.id);
                }}
              />
              <span className="type-help [overflow-wrap:anywhere]">
                {one.name}
              </span>
              <span className="text-xl font-semibold">
                {count(one.credits)} texts
              </span>
              <span className="type-body">
                {money(one.price)}{" "}
                <span className="text-muted-foreground">({each(one)})</span>
              </span>
              <span
                aria-hidden
                className={cn(
                  "absolute top-4 right-4 grid size-6 place-items-center rounded-full border-2",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong",
                )}
              >
                {on ? <Check className="size-4" strokeWidth={3} /> : null}
              </span>
            </label>
          );
        })}
      </div>
      <ChangeError error={state.error} />
      <Button
        className="sm:justify-self-start"
        disabled={!pack || state.isLoading || leaving}
        onClick={pay}
      >
        {state.isLoading || leaving
          ? "Opening the payment page"
          : pack
            ? `Pay ${money(pack.price)}`
            : "Pay"}
      </Button>
    </div>
  );
}

/** The business's texts to customers: what is left, buying more, and where they went. */
export function Texts({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useSmsCreditsQuery({
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const view = found.data;
  const buys = me.status === "APPROVED" && can(me, "sms_credits.buy");
  return (
    <div className="grid gap-6">
      <h1 className="sr-only">SMS balance</h1>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="texts" />}
      />
      {view ? (
        <>
          <section className="grid gap-4 panel sm:grid-cols-2">
            <div className="grid content-start gap-1">
              <p className="type-help">SMS you can send now</p>
              <p className="text-4xl font-semibold tabular-nums">
                {count(view.available)}
              </p>
              {view.held === "0" ? null : (
                <p className="type-help">
                  {count(view.held)} more are set aside for messages being sent.
                </p>
              )}
              <ButtonLink href="#top-up" className="mt-2 justify-self-start">
                Top up SMS
              </ButtonLink>
            </div>
            {view.month ? <Month month={view.month} /> : null}
          </section>

          <section id="top-up" className="grid scroll-mt-24 gap-3">
            <div className="grid gap-1">
              <h2 className="type-section-title">Top up SMS</h2>
              <p className="type-help max-w-prose">
                Used when you text customers a receipt, a reminder or a message.
                What you buy does not end with the month. A long message counts
                as two or more.
              </p>
            </div>
            {view.packs.length === 0 ? (
              <div className="grid justify-items-start gap-3">
                <p className="type-body">
                  No SMS bundle is on sale yet. Write to Omari and say how many
                  you need.
                </p>
                <ButtonLink
                  variant="outline"
                  href={`/app/b/${businessId}/help`}
                >
                  Write to Omari
                </ButtonLink>
              </div>
            ) : buys ? (
              <Buy businessId={businessId} packs={view.packs} />
            ) : (
              <p className="type-help">
                You can buy texts once your business is verified.
              </p>
            )}
          </section>

          <section className="panel grid gap-3">
            <h2 className="type-section-title">History</h2>
            {view.entries.length === 0 ? (
              <p className="type-help">
                {after ? "Nothing older." : "Nothing yet."}
              </p>
            ) : (
              <ul className="grid gap-3">
                {view.entries.map((entry) => (
                  <li
                    key={entry.id}
                    className="list-line flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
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
              shown={view.entries.length}
              after={after}
              busy={found.isFetching}
              next={view.next}
              onPage={setAfter}
              words={{ first: "Newest first", more: "Older" }}
            />
          </section>
        </>
      ) : null}
    </div>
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
