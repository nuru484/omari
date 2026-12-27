"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import { MessageSquare } from "lucide-react";
import {
  type Audience,
  CAMPAIGN_FIELDS,
  CAMPAIGN_TEXT_MAX,
  type CampaignRow,
  campaignWord,
  can,
  isSmsDaytime,
  type MembershipView,
  newId,
  SMS_DAY_FROM,
  SMS_DAY_TO,
} from "@omari/core";
import { FactsSkeleton, Loading } from "@/components/skeletons";
import {
  BackTo,
  FactList,
  Part,
  RecordPage,
} from "@/components/business/detail";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type SubmitEvent, useEffect, useId, useRef, useState } from "react";

import {
  ChangeError,
  Confirm,
  errorCode,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { SelectField } from "@/components/ui/select-field";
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
import { Textarea } from "@/components/ui/textarea";
import { useBranchesQuery } from "@/redux/business-api";
import { useProductsQuery } from "@/redux/catalogue-api";
import {
  useCampaignPreviewQuery,
  useCampaignQuery,
  useCampaignsQuery,
  useChangeCampaignMutation,
  useStartCampaignMutation,
} from "@/redux/messages-api";

const count = (n: number | string) => Number(n).toLocaleString("en-GH");
const people = (n: number) =>
  `${count(n)} ${n === 1 ? "customer" : "customers"}`;
const creditsOf = (n: number | string) =>
  `${count(n)} ${Number(n) === 1 ? "credit" : "credits"}`;

const live = (row: Pick<CampaignRow, "status">) =>
  row.status === "SCHEDULED" ||
  row.status === "SENDING" ||
  row.status === "PAUSED";

function StatusBadge({ row }: { row: CampaignRow }) {
  const word = campaignWord(row);
  return (
    <Badge
      variant={
        row.status === "DONE"
          ? "success"
          : row.status === "CANCELLED"
            ? "secondary"
            : row.heldByOmari || row.status === "PAUSED"
              ? "warning"
              : "outline"
      }
    >
      {word}
    </Badge>
  );
}

/** The value after a pause in typing, so a count is asked for once a thought. */
function useSettled<T>(value: T, ms = 500): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [value, ms]);
  return settled;
}

/**
 * UI-SPEC item 211: the messages a business has sent its customers,
 * newest first, each with where it stands.
 */
export function CampaignList({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useCampaignsQuery({
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.campaigns ?? [];
  const base = `/app/b/${businessId}/messages`;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h2 className="type-section-title">Messages to customers</h2>
        <p className="type-help max-w-prose">
          News and offers by text message, to customers who agreed to get them.
          Every message ends with a link to stop.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {me.status === "APPROVED" ? (
          <ButtonLink href={`${base}/new`}>New message</ButtonLink>
        ) : null}
        {can(me, "sms_credits.buy") ? (
          <ButtonLink variant="outline" href={`/app/b/${businessId}/texts`}>
            Top up SMS
          </ButtonLink>
        ) : null}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? after
              ? "Nothing older."
              : "No message yet."
            : undefined
        }
        skeleton={<PageBody of="messages" />}
      />
      {rows.length > 0 ? (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.id} className="list-line grid gap-1.5">
              <Link
                href={`${base}/${row.id}`}
                className="type-body line-clamp-1 font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline"
              >
                {row.text}
              </Link>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <StatusBadge row={row} />
                <span className="type-help">
                  {count(row.sent)} of {people(row.recipients)},{" "}
                  {when(row.sendAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "Newest first", more: "Older" }}
      />
    </section>
  );
}

type Kind = "ALL" | "BOUGHT" | "BRANCH" | "NOT_BOUGHT" | "PRODUCT";

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "ALL", label: "Everyone who agreed to messages" },
  { kind: "BRANCH", label: "Those who bought at a branch" },
  { kind: "PRODUCT", label: "Those who bought a product" },
  { kind: "BOUGHT", label: "Those who bought lately" },
  { kind: "NOT_BOUGHT", label: "Those who have not bought lately" },
];

/** The time a date and time field holds, in this browser's own zone. */
const typedTime = (value: string): Date | null => {
  const at = new Date(value);
  return value && !Number.isNaN(at.getTime()) ? at : null;
};

/**
 * UI-SPEC item 212: a new message on one page. The text with its fields
 * and its fixed stop link, who it is for with a live count, what it costs,
 * who it comes from and when it goes.
 */
export function NewCampaign({ me }: { me: MembershipView }) {
  const id = useId();
  const router = useRouter();
  const { businessId } = me;
  const base = `/app/b/${businessId}/messages`;
  // One id for this page: sent twice, it is one message.
  const [campaignId] = useState(newId);
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind>("ALL");
  const [branchId, setBranchId] = useState("");
  const [productId, setProductId] = useState("");
  const [search, setSearch] = useState("");
  const [days, setDays] = useState("30");
  const [later, setLater] = useState(false);
  const [time, setTime] = useState("");
  const [problem, setProblem] = useState<string>();
  const [start, state] = useStartCampaignMutation();

  const branches = useBranchesQuery(businessId, { skip: kind !== "BRANCH" });
  const settledSearch = useSettled(search.trim());
  const products = useProductsQuery(
    { businessId, ...(settledSearch ? { search: settledSearch } : {}) },
    { skip: kind !== "PRODUCT" },
  );

  const dayCount = /^[0-9]{1,3}$/.test(days.trim()) ? Number(days.trim()) : 0;
  const audience: Audience | null =
    kind === "ALL"
      ? { kind: "ALL" }
      : kind === "BRANCH"
        ? branchId
          ? { branchId, kind: "BRANCH" }
          : null
        : kind === "PRODUCT"
          ? productId
            ? { kind: "PRODUCT", productId }
            : null
          : dayCount >= 1 && dayCount <= 365
            ? {
                bought: kind === "BOUGHT",
                days: dayCount,
                kind: "LAST_PURCHASE",
              }
            : null;
  const settledText = useSettled(text.trim());
  const asked =
    audience && settledText
      ? { audience, businessId, text: settledText }
      : null;
  const preview = useCampaignPreviewQuery(
    asked ?? { audience: { kind: "ALL" }, businessId, text: "" },
    { skip: asked === null },
  );
  const view = asked ? preview.data : undefined;
  const blocked =
    !view ||
    view.recipients === 0 ||
    view.short !== "0" ||
    view.overLimit ||
    view.paused !== null ||
    view.parts > 6;

  const insert = (field: string) => {
    const at = box.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, at)}${field}${text.slice(at)}`;
    if (next.length <= CAMPAIGN_TEXT_MAX) setText(next);
    box.current?.focus();
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!audience || !text.trim()) return;
    let sendAt: null | string = null;
    if (later) {
      const at = typedTime(time);
      if (!at || at <= new Date()) {
        setProblem("Choose a day and time that is still to come.");
        return;
      }
      if (!isSmsDaytime(at)) {
        setProblem(
          `Messages go out between ${String(SMS_DAY_FROM)} in the morning and ${String(SMS_DAY_TO - 12)} at night, Ghana time.`,
        );
        return;
      }
      sendAt = at.toISOString();
    }
    setProblem(undefined);
    void start({
      audience,
      businessId,
      id: campaignId,
      sendAt,
      text: text.trim(),
    }).then((result) => {
      if (result.data) router.push(`${base}/${result.data.id}`);
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="grid gap-2">
        <p className="type-eyebrow">
          <Link href={base} className="underline underline-offset-4">
            Messages
          </Link>
        </p>
        <h1 className="type-page-title">New message</h1>
      </div>

      <section className="panel grid gap-4">
        <h2 className="type-section-title">What it says</h2>
        <Field>
          <FieldLabel htmlFor={`${id}-text`}>Message</FieldLabel>
          <Textarea
            placeholder="Fresh bread is ready at the shop today. Come and get some."
            ref={box}
            id={`${id}-text`}
            value={text}
            rows={5}
            maxLength={CAMPAIGN_TEXT_MAX}
            aria-describedby={`${id}-text-help`}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <FieldDescription id={`${id}-text-help`}>
            {count(text.length)} of {count(CAMPAIGN_TEXT_MAX)} characters.
            {view
              ? ` With the name and the stop link it is ${
                  view.parts === 1
                    ? "1 part"
                    : `up to ${String(view.parts)} parts`
                } a customer, and each part uses a credit.`
              : ""}
          </FieldDescription>
        </Field>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {CAMPAIGN_FIELDS.map((item) => (
            <Button
              key={item.field}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                insert(item.field);
              }}
            >
              Add {item.means.toLowerCase()}
            </Button>
          ))}
        </div>
        <p className="type-help max-w-prose">
          Every message ends with a link the customer can press to stop your
          messages. It is added for you and cannot be taken out.
        </p>
      </section>

      <section className="panel grid gap-4">
        <h2 className="type-section-title">Who it is for</h2>
        <Field>
          <FieldLabel htmlFor={`${id}-kind`}>Customers</FieldLabel>
          <SelectField
            id={`${id}-kind`}
            value={kind}
            onChange={(next) => {
              setKind(next as Kind);
            }}
          >
            {KINDS.map((option) => (
              <option key={option.kind} value={option.kind}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <FieldDescription>
            Only customers who agreed to messages are ever counted, whatever you
            choose.
          </FieldDescription>
        </Field>
        {kind === "BRANCH" ? (
          <Field>
            <FieldLabel htmlFor={`${id}-branch`}>Branch</FieldLabel>
            <SelectField
              id={`${id}-branch`}
              value={branchId}
              onChange={(next) => {
                setBranchId(next);
              }}
            >
              <option value="">Choose a branch</option>
              {(branches.data ?? []).map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </SelectField>
          </Field>
        ) : null}
        {kind === "PRODUCT" ? (
          <div className="grid gap-4 @container">
            <div className="grid gap-4 @md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${id}-search`}>
                  Find the product
                </FieldLabel>
                <Input
                  placeholder="Name or barcode"
                  id={`${id}-search`}
                  value={search}
                  maxLength={120}
                  autoComplete="off"
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setProductId("");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-product`}>Product</FieldLabel>
                <SelectField
                  id={`${id}-product`}
                  value={productId}
                  onChange={(next) => {
                    setProductId(next);
                  }}
                >
                  <option value="">
                    {products.isFetching ? "Looking" : "Choose a product"}
                  </option>
                  {(products.data?.products ?? []).map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>
          </div>
        ) : null}
        {kind === "BOUGHT" || kind === "NOT_BOUGHT" ? (
          <Field {...(audience ? {} : { "data-invalid": true })}>
            <FieldLabel htmlFor={`${id}-days`}>In the last days</FieldLabel>
            <Input
              placeholder="30"
              id={`${id}-days`}
              value={days}
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              className="sm:max-w-32"
              aria-invalid={audience ? undefined : true}
              onChange={(event) => {
                setDays(event.target.value);
              }}
            />
            {audience ? null : (
              <FieldError>Enter a number of days, from 1 to 365.</FieldError>
            )}
          </Field>
        ) : null}
      </section>

      <section className="panel grid gap-4">
        <h2 className="type-section-title">Before you send</h2>
        {asked === null ? (
          <p className="type-help">
            Write the message and choose who it is for to see how many people
            and credits it comes to.
          </p>
        ) : (
          <ListState
            error={preview.error}
            loading={preview.isLoading || (preview.isFetching && !view)}
            onRetry={() => void preview.refetch()}
            skeleton={
              <Loading>
                <FactsSkeleton rows={4} />
              </Loading>
            }
          />
        )}
        {view ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["Goes to", people(view.recipients)],
                  ["Uses", creditsOf(view.credits)],
                  ["You have", creditsOf(view.available)],
                  ["Comes from", view.sender],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="grid gap-0.5">
                  <dt className="type-help">{label}</dt>
                  <dd className="type-body font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            {view.paused !== null ? (
              <Alert variant="destructive">
                <AlertTitle>Omari has stopped your messages</AlertTitle>
                <AlertDescription className="[overflow-wrap:anywhere]">
                  {view.paused || "Contact Omari to find out why."}
                </AlertDescription>
              </Alert>
            ) : view.recipients === 0 ? (
              <Alert>
                <AlertTitle>Nobody to send to</AlertTitle>
                <AlertDescription>
                  Nobody in this group has agreed to messages. A customer agrees
                  on the payment page, or when you record that they said yes.
                </AlertDescription>
              </Alert>
            ) : view.overLimit ? (
              <Alert variant="destructive">
                <AlertTitle>Too many people for one day</AlertTitle>
                <AlertDescription>
                  Choose a smaller group, or send the rest tomorrow.
                </AlertDescription>
              </Alert>
            ) : view.short !== "0" ? (
              <Alert variant="destructive">
                <AlertTitle>You are {creditsOf(view.short)} short</AlertTitle>
                <AlertDescription>
                  <Link href={base} className="underline underline-offset-4">
                    Buy credits
                  </Link>{" "}
                  and come back, or choose a smaller group.
                </AlertDescription>
              </Alert>
            ) : null}
            {view.example ? (
              <div className="grid gap-1">
                <p className="type-help">As the first customer gets it</p>
                <p className="type-body rounded-control border bg-card p-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {view.example}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="panel grid gap-4">
        <h2 className="type-section-title">When it goes</h2>
        <Field>
          <FieldLabel htmlFor={`${id}-when`}>Start</FieldLabel>
          <SelectField
            id={`${id}-when`}
            value={later ? "later" : "now"}
            className="sm:max-w-xs"
            onChange={(next) => {
              setLater(next === "later");
              setProblem(undefined);
            }}
          >
            <option value="now">
              {view && new Date(view.startsAt) > new Date()
                ? "At 8 in the morning"
                : "Now"}
            </option>
            <option value="later">At a time I choose</option>
          </SelectField>
          <FieldDescription>
            Messages only go out between {SMS_DAY_FROM} in the morning and{" "}
            {SMS_DAY_TO - 12} at night.
          </FieldDescription>
        </Field>
        {later ? (
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-time`}>Day and time</FieldLabel>
            <Input
              id={`${id}-time`}
              type="datetime-local"
              value={time}
              className="sm:max-w-xs"
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTime(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
        ) : null}
      </section>

      <div className="grid gap-3">
        <ChangeError error={state.error} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" disabled={blocked || state.isLoading}>
            {state.isLoading
              ? "Starting"
              : view && !blocked
                ? `Send to ${people(view.recipients)}`
                : "Send"}
          </Button>
          <ButtonLink variant="outline" href={base}>
            Cancel
          </ButtonLink>
        </div>
      </div>
    </form>
  );
}

/**
 * UI-SPEC item 213: one message and what became of it. While it is not
 * over the page asks again every few seconds.
 */
export function CampaignRecord({ me }: { me: MembershipView }) {
  const { campaignId } = useParams<{ campaignId: string }>();
  const { businessId } = me;
  const found = useCampaignQuery({ businessId, campaignId });
  const [change] = useChangeCampaignMutation();
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof errorCode>>();
  const campaign = found.data;
  const going = campaign ? live(campaign) : true;
  const { refetch } = found;
  // While it is not over, look again every few seconds.
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => void refetch(), 5_000);
    return () => {
      clearInterval(timer);
    };
  }, [going, refetch]);
  const base = `/app/b/${businessId}/messages`;
  const act = (action: "cancel" | "pause" | "resume") =>
    change({ action, businessId, campaignId }).then((result) => {
      setFailure(result.error ? errorCode(result.error) : undefined);
      return result.error;
    });

  if (!campaign)
    return (
      <section className="grid gap-4">
        <BackTo href={base} />
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="messages/:id" />}
        />
      </section>
    );
  const { results } = campaign;
  const skipped =
    results.skipped.consent + results.skipped.gone + results.skipped.cancelled;
  const facts: [string, string][] = [
    ["Sent", count(campaign.sent)],
    ["Reached the phone", count(results.delivered)],
    ["Did not arrive", count(results.failed)],
    ["Still waiting", count(results.waiting)],
    ["Not sent", count(skipped)],
    ["Stopped messages since", count(results.optOuts)],
  ];
  const approved = me.status === "APPROVED";
  return (
    <section className="grid gap-4">
      <BackTo href={base} />
      <RecordPage
        icon={MessageSquare}
        title={people(campaign.recipients)}
        badge={<StatusBadge row={campaign} />}
        subtitle={campaign.audience}
        actions={
          approved && going ? (
            <>
              {campaign.status === "PAUSED" ? (
                <Button onClick={() => void act("resume")}>Carry on</Button>
              ) : (
                <Button variant="outline" onClick={() => void act("pause")}>
                  Pause
                </Button>
              )}
              <Button
                variant="destructive-outline"
                onClick={() => {
                  setAsking(true);
                }}
              >
                Cancel the message
              </Button>
            </>
          ) : null
        }
        facts={[
          ["From", campaign.sender],
          ["Made", when(campaign.createdAt)],
          ["By", campaign.by],
          [
            "Starts",
            campaign.status === "SCHEDULED" ? when(campaign.sendAt) : null,
          ],
          ["Ended", campaign.finishedAt ? when(campaign.finishedAt) : null],
          [
            "Credits",
            `${count(campaign.credits.used)} used of ${count(campaign.credits.held)}`,
          ],
        ]}
      >
        {campaign.heldByOmari ? (
          <Alert variant="destructive">
            <AlertTitle>Omari has stopped your messages</AlertTitle>
            <AlertDescription>
              This message waits where it is. Nothing is lost, and the credits
              set aside for it are still yours. Contact Omari to find out why.
            </AlertDescription>
          </Alert>
        ) : campaign.pausedFor === "NO_CREDITS" ? (
          <Alert variant="destructive">
            <AlertTitle>Out of SMS credits</AlertTitle>
            <AlertDescription>
              <Link href={base} className="underline underline-offset-4">
                Buy credits
              </Link>
              , then carry on.
            </AlertDescription>
          </Alert>
        ) : null}
        {failure ? (
          <Alert variant="destructive">
            <AlertDescription>
              That could not be done. The message may have moved on: look again.
            </AlertDescription>
          </Alert>
        ) : null}
        <Part title="What it says">
          <p className="type-body whitespace-pre-wrap [overflow-wrap:anywhere]">
            {campaign.example ?? campaign.text}
          </p>
        </Part>
        <Part title="What became of it">
          <FactList rows={facts} />
          {skipped > 0 ? (
            <p className="type-help max-w-prose">
              Not sent:{" "}
              {[
                results.skipped.consent > 0
                  ? `${count(results.skipped.consent)} had stopped messages before their turn`
                  : null,
                results.skipped.gone > 0
                  ? `${count(results.skipped.gone)} had asked to be forgotten`
                  : null,
                results.skipped.cancelled > 0
                  ? `${count(results.skipped.cancelled)} were waiting when it was cancelled`
                  : null,
              ]
                .filter(Boolean)
                .join("; ")}
              . They used no credits.
            </p>
          ) : null}
        </Part>
        {asking ? (
          <Confirm
            title="Cancel this message?"
            confirmLabel="Cancel the message"
            destructive
            onClose={() => {
              setAsking(false);
            }}
            onConfirm={() => act("cancel")}
          >
            {`${people(results.waiting)} still waiting will get nothing, and the credits set aside for them come back to you. Those already sent cannot be called back.`}
          </Confirm>
        ) : null}
      </RecordPage>
    </section>
  );
}
