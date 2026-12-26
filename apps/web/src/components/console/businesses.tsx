"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  BUSINESS_STATUSES,
  localPhone,
  type OperatorPermission,
} from "@omari/core";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  ChangeError,
  Confirm,
  DEVICE_WORDS,
  ListState,
  roleWord,
} from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type BusinessProfile,
  type BusinessRecord,
  useBusinessProfileQuery,
  useConfirmOwnerChangeMutation,
  useConsoleBusinessesQuery,
  useConsoleMeQuery,
  useOpenRecordMutation,
  usePauseMessagesMutation,
  useRecordSubscriptionPaymentMutation,
  useRecordSmsComplaintMutation,
  useSetPersonLockedMutation,
  useDecideMutation,
  useSetSuspendedMutation,
} from "@/redux/console-api";

import {
  categoryWord,
  Pager,
  ReasonDialog,
  statusVariant,
  statusWord,
  when,
} from "./shared";
import { GiveDays, MoveToPlan } from "./plans";
import { GrantSmsCredits, MonthlyTexts } from "./sms-packs";

/** UI-SPEC 4.1 item 49: every business, by status and by a search of name or merchant code. */
export function BusinessList() {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [filter, setFilter] = useState<{
    after?: string;
    search?: string;
    status?: string;
  }>({});
  const limit = usePageSize();
  const found = useConsoleBusinessesQuery({ ...filter, limit });
  const rows = found.data?.businesses ?? [];

  const search = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { after: _page, search: _old, ...rest } = filter;
    setFilter(typed.trim() ? { ...rest, search: typed.trim() } : rest);
  };

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Businesses</h1>
      <form onSubmit={search} className="list-filters grid gap-3">
        <Field className="sm:max-w-sm">
          <FieldLabel htmlFor={`${id}-search`}>
            Name or merchant code
          </FieldLabel>
          <Input
            placeholder="Name or merchant code"
            id={`${id}-search`}
            type="search"
            value={typed}
            maxLength={120}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {["", ...BUSINESS_STATUSES].map((status) => {
          const chosen = (filter.status ?? "") === status;
          return (
            <Button
              key={status}
              size="sm"
              variant={chosen ? "default" : "outline"}
              aria-pressed={chosen}
              onClick={() => {
                const { after: _page, status: _old, ...rest } = filter;
                setFilter(status ? { ...rest, status } : rest);
              }}
            >
              {status ? statusWord(status) : "All"}
            </Button>
          );
        })}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "No business matches. Try another name, or all statuses."
            : undefined
        }
        skeleton={<PageBody of="businesses" side="console" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-2">
                <Link
                  href={`/console/businesses/${row.id}`}
                  className="type-body font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                >
                  {row.name}
                </Link>
                <p className="type-help">
                  <span className="type-identifier">{row.merchantCode}</span>.{" "}
                  {categoryWord(row.category)}
                </p>
                <div>
                  <Badge variant={statusVariant(row.status)}>
                    {statusWord(row.status)}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead>Merchant code</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Since</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="max-w-[40%]">
                    <Link
                      href={`/console/businesses/${row.id}`}
                      title={row.name}
                      className="line-clamp-1 min-w-0 font-medium whitespace-normal underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell className="type-identifier">
                    {row.merchantCode}
                  </TableCell>
                  <TableCell>{categoryWord(row.category)}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(row.status)}>
                      {statusWord(row.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {when(row.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        shown={rows.length}
        after={filter.after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the first", more: "More businesses" }}
        onPage={(after) => {
          const { after: _old, ...rest } = filter;
          setFilter(after ? { ...rest, after } : rest);
        }}
      />
    </section>
  );
}

function Record({
  businessId,
  mayLock,
  record,
}: {
  businessId: string;
  /** Whether this operator may lock a person's sign-in. */
  mayLock: boolean;
  record: BusinessRecord;
}) {
  const [setLocked] = useSetPersonLockedMutation();
  // The record was opened once, for a reason: what is locked or lifted
  // since is kept here, not asked for again.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [acting, setActing] = useState<
    (BusinessRecord["staff"][number] & { lock: boolean }) | null
  >(null);
  const failed = (result: { error?: CallError }) => result.error;
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h3 className="type-card-title">Payout wallet</h3>
        <p className="type-body">
          {record.wallet
            ? `${record.wallet.network} ${localPhone(record.wallet.msisdn)}${record.wallet.confirmed ? ", confirmed by code" : ", not confirmed"}`
            : "None on file."}
        </p>
      </section>
      <section className="grid gap-2">
        <h3 className="type-card-title">Staff</h3>
        <ul className="grid gap-2">
          {record.staff.map((member) => (
            <li
              key={member.phone}
              className="list-line flex flex-wrap items-center gap-x-3 gap-y-1"
            >
              <span className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                {member.name ?? localPhone(member.phone)}
              </span>
              {member.name ? (
                <span className="type-help whitespace-nowrap">
                  {localPhone(member.phone)}
                </span>
              ) : null}
              <Badge variant="outline">{roleWord(member.role)}</Badge>
              {member.status === "SUSPENDED" ? (
                <Badge variant="warning">Suspended</Badge>
              ) : null}
              {(changed[member.personId] ?? member.locked) ? (
                <Badge variant="destructive">Sign-in locked</Badge>
              ) : null}
              {mayLock ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className={
                    (changed[member.personId] ?? member.locked)
                      ? ""
                      : "text-destructive"
                  }
                  onClick={() => {
                    setActing({
                      ...member,
                      lock: !(changed[member.personId] ?? member.locked),
                    });
                  }}
                >
                  {(changed[member.personId] ?? member.locked)
                    ? "Lift the lock"
                    : "Lock sign-in"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {acting ? (
          <ReasonDialog
            title={
              acting.lock
                ? `Lock ${acting.name ?? localPhone(acting.phone)}'s sign-in?`
                : `Lift the lock on ${acting.name ?? localPhone(acting.phone)}?`
            }
            confirmLabel={acting.lock ? "Lock sign-in" : "Lift the lock"}
            destructive={acting.lock}
            help="Kept in the audit trail. The business sees that it was done, not why."
            onClose={() => {
              setActing(null);
            }}
            onConfirm={(reason) =>
              setLocked({
                businessId,
                locked: acting.lock,
                personId: acting.personId,
                reason,
              }).then((result) => {
                if (!result.error)
                  setChanged((now) => ({
                    ...now,
                    [acting.personId]: acting.lock,
                  }));
                return failed(result);
              })
            }
          >
            {acting.lock
              ? "For when someone else may hold their number. They are signed out everywhere at once, and nobody can sign in as them or reset their password, in any business they work at, until the lock is lifted."
              : "Lift it only once you have proven who they are and their number is theirs again. Every phone and browser they use will ask for a code."}
          </ReasonDialog>
        ) : null}
      </section>
      <section className="grid gap-2">
        <h3 className="type-card-title">Branches</h3>
        <ul className="grid gap-2">
          {record.branches.map((branch) => (
            <li
              key={branch.name}
              className="list-line type-body [overflow-wrap:anywhere]"
            >
              {[branch.name, branch.location].filter(Boolean).join(", ")}
              {branch.status === "CLOSED" ? " (closed)" : ""}
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-2">
        <h3 className="type-card-title">Phones</h3>
        {record.phones.length === 0 ? (
          <p className="type-help">No phone is set up.</p>
        ) : (
          <ul className="grid gap-2">
            {record.phones.map((phone) => (
              <li
                key={phone.code}
                className="list-line flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <span className="type-identifier">{phone.code}</span>
                <span className="type-body min-w-0 [overflow-wrap:anywhere]">
                  {phone.name ?? "Unnamed"}
                </span>
                <Badge variant="outline">{DEVICE_WORDS[phone.status]}</Badge>
                <span className="type-help whitespace-nowrap">
                  {phone.lastSeenAt
                    ? `Last seen ${when(phone.lastSeenAt)}`
                    : "Not seen yet"}
                  {phone.appVersion ? `, app ${phone.appVersion}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
});
const day = (iso: string) => DAY.format(new Date(iso));

const BILLING: Record<
  BusinessProfile["subscription"]["status"],
  {
    badge: "destructive" | "info" | "secondary" | "success";
    date: string;
    word: string;
  }
> = {
  ACTIVE: { badge: "success", date: "Paid until", word: "Paid" },
  CANCELLED: { badge: "secondary", date: "Ended", word: "Ended" },
  PAST_DUE: { badge: "destructive", date: "Due since", word: "Past due" },
  SUSPENDED: {
    badge: "destructive",
    date: "Unpaid since",
    word: "Stopped, unpaid",
  },
  TRIAL: { badge: "info", date: "Trial until", word: "Trial" },
};

/** What an operator did, as a line of the business's history. */
const DONE: Record<string, string> = {
  "business.approved": "Approved the business",
  "payment_account.mode_changed": "Changed whose account takes its payments",
  "business.in_review": "Started the review",
  "business.needs_info": "Asked for more information",
  "business.reinstated": "Reinstated the business",
  "business.rejected": "Turned the business away",
  "business.suspended": "Suspended the business",
  "merchant.record_opened": "Opened its staff, phones and wallet",
  "messages.paused": "Stopped its messages to customers",
  "messages.resumed": "Allowed its messages to customers",
  "ownership.transferred": "Changed the owner",
  "person.locked": "Locked a person's sign-in",
  "person.unlocked": "Lifted a lock on a sign-in",
  "plan.business_moved": "Changed the plan",
  "sender_id.approved": "Approved its sender name",
  "sender_id.rejected": "Refused its sender name",
  "sms_allowance.changed": "Changed the monthly texts",
  "sms_credits.granted": "Gave extra texts",
  "sms_complaint.recorded": "Recorded a complaint",
  "subscription.payment_recorded": "Recorded a payment",
  "subscription.time_given": "Extended the paid period",
  "support.answered": "Answered a support message",
  "wallet.change_approved": "Approved a new payout wallet",
  "wallet.change_rejected": "Refused a new payout wallet",
};
/** An action nobody has worded yet still reads as words. */
const doneWord = (action: string) => {
  const plain = action.replaceAll(/[._]/g, " ");
  return DONE[action] ?? plain.charAt(0).toUpperCase() + plain.slice(1);
};

interface ManageItem {
  action: Action;
  destructive?: boolean;
  help: string;
  label: string;
}

/** Everything that can be done to one part of the record, behind one button. */
function Manage({
  items,
  name,
  onPick,
}: {
  items: readonly ManageItem[];
  /** The part, for someone who hears the button and not its heading. */
  name: string;
  onPick: (action: Action) => void;
}) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="sm" />}
        aria-label={`Manage ${name}`}
      >
        Manage
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {items.map(({ action, destructive, help, label }) => (
          <DropdownMenuItem
            key={action}
            variant={destructive ? "destructive" : "default"}
            className="grid gap-0.5 py-2"
            onClick={() => {
              onPick(action);
            }}
          >
            <span className="font-medium">{label}</span>
            <span className="type-help">{help}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Action =
  | "allow"
  | "complaint"
  | "confirm"
  | "credits"
  | "days"
  | "open"
  | "paid"
  | "plan"
  | "reinstate"
  | "stop"
  | "suspend"
  | "texts"
  | "turn-away";

/**
 * UI-SPEC 4.1 items 50 to 52: a business's profile, read-only. The parts
 * that name people and numbers open only with a reason, which the business
 * can see in its own audit trail.
 */
export function BusinessRecordPage() {
  const { businessId } = useParams<{ businessId: string }>();
  const profile = useBusinessProfileQuery(businessId);
  const [openRecord, opened] = useOpenRecordMutation();
  const [setSuspended] = useSetSuspendedMutation();
  const [decide] = useDecideMutation();
  const [confirmOwnerChange] = useConfirmOwnerChangeMutation();
  const [pauseMessages] = usePauseMessagesMutation();
  const [recordPayment] = useRecordSubscriptionPaymentMutation();
  const [recordComplaint] = useRecordSmsComplaintMutation();
  const me = useConsoleMeQuery();
  const may = (permission: OperatorPermission) =>
    me.data?.operator.permissions.includes(permission) ?? false;
  const bills = may("plan.manage");
  const polices = may("merchant.suspend");
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const business = profile.data;
  const failed = (result: { error?: CallError }) => result.error;

  if (!business)
    return (
      <section className="grid gap-4">
        <BackTo href="/console/businesses" />
        <ListState
          error={profile.error}
          loading={profile.isLoading}
          onRetry={() => void profile.refetch()}
          skeleton={<PageBody of="businesses/:id" side="console" />}
        />
      </section>
    );

  const { messages, sms, subscription } = business;
  const billing = BILLING[subscription.status];
  const unverified = ["DRAFT", "IN_REVIEW", "NEEDS_INFO", "SUBMITTED"].includes(
    business.status,
  );

  return (
    <section className="grid gap-4">
      <BackTo href="/console/businesses" />
      <RecordPage
        title={business.name}
        badge={
          <Badge variant={statusVariant(business.status)}>
            {statusWord(business.status)}
          </Badge>
        }
        actions={
          business.status === "SUSPENDED" && polices ? (
            <Button
              onClick={() => {
                setAction("reinstate");
              }}
            >
              Reinstate
            </Button>
          ) : null
        }
        facts={[
          ["Merchant code", business.merchantCode],
          ["Business type", categoryWord(business.category)],
          [
            "Company registration",
            business.registration === "REGISTERED"
              ? "Registered"
              : "Not registered",
          ],
          ["On Omari since", day(business.createdAt)],
          ["Staff", String(business.staff)],
          ["Branches", String(business.branches)],
          ["Phones", String(business.phones)],
        ]}
      >
        {business.ownerChangePending ? (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-warning-tint px-5 py-4">
            <p className="type-body min-w-0 flex-1 basis-64">
              <span className="font-semibold">
                The owner asked to hand this business over.
              </span>{" "}
              It waits for you to confirm.
            </p>
            <Button
              size="sm"
              onClick={() => {
                setAction("confirm");
              }}
            >
              Confirm the change
            </Button>
          </section>
        ) : null}
        <div className="grid items-start gap-4 @[80rem]/main:grid-cols-2">
          <Part
            title="Billing"
            actions={
              bills ? (
                <Manage
                  name="billing"
                  onPick={setAction}
                  items={[
                    {
                      action: "plan",
                      help: "Move it to another plan and price.",
                      label: "Change plan",
                    },
                    ...(subscription.status === "CANCELLED"
                      ? []
                      : ([
                          {
                            action: "paid",
                            help: "A month paid by bank transfer or cash.",
                            label: "Record a payment",
                          },
                          {
                            action: "days",
                            help: "Add free days to the time it has.",
                            label: "Extend the paid period",
                          },
                        ] satisfies ManageItem[])),
                  ]}
                />
              ) : null
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-2xl leading-tight font-semibold tracking-tight">
                {business.plan.name}
              </p>
              <Badge variant={billing.badge}>{billing.word}</Badge>
            </div>
            <p className="type-help">
              {subscription.paidThrough
                ? `${billing.date} ${day(subscription.paidThrough)}`
                : "The trial starts at approval"}
            </p>
          </Part>
          <Part
            title="Text messages"
            actions={
              <Manage
                name="text messages"
                onPick={setAction}
                items={[
                  ...(bills
                    ? ([
                        {
                          action: "texts",
                          help: "How many it gets on the 1st of every month.",
                          label: "Change the monthly texts",
                        },
                        ...(business.status === "APPROVED"
                          ? ([
                              {
                                action: "credits",
                                help: "Once, on top of the monthly ones.",
                                label: "Give extra texts",
                              },
                            ] satisfies ManageItem[])
                          : []),
                      ] satisfies ManageItem[])
                    : []),
                  ...(polices
                    ? ([
                        {
                          action: "complaint",
                          help: "Someone complained about its messages.",
                          label: "Record a complaint",
                        },
                        messages.stopped
                          ? {
                              action: "allow",
                              help: "Those that were waiting carry on.",
                              label: "Allow messages to customers",
                            }
                          : {
                              action: "stop",
                              destructive: true,
                              help: "Receipts are still sent.",
                              label: "Stop messages to customers",
                            },
                      ] satisfies ManageItem[])
                    : []),
                ]}
              />
            }
          >
            {sms.allowance > 0 ? (
              <div className="grid gap-2">
                <p className="type-body">
                  <span className="text-2xl leading-tight font-semibold tracking-tight tabular-nums">
                    {sms.left.toLocaleString("en-GH")}
                  </span>{" "}
                  of {sms.allowance.toLocaleString("en-GH")} left this month
                </p>
                <div
                  role="meter"
                  aria-label="Texts left this month"
                  aria-valuemin={0}
                  aria-valuemax={sms.allowance}
                  aria-valuenow={sms.left}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="bar-stretch h-full rounded-full bg-primary"
                    style={{
                      width: `${String(Math.min(100, (sms.left * 100) / sms.allowance))}%`,
                    }}
                  />
                </div>
                <p className="type-help">
                  {sms.own ? "Agreed for this business" : "From its plan"}
                </p>
              </div>
            ) : (
              <p className="type-body">No monthly texts.</p>
            )}
            {messages.stopped ? (
              <p className="type-body rounded-control bg-destructive-tint p-3 [overflow-wrap:anywhere]">
                <span className="font-semibold">
                  Messages to customers stopped {day(messages.stopped.at)}.
                </span>{" "}
                {messages.stopped.reason}
              </p>
            ) : null}
            {messages.complaints > 0 ? (
              <div className="grid gap-2 rounded-control bg-warning-tint p-3">
                <p className="type-body font-semibold">
                  {messages.complaints}{" "}
                  {messages.complaints === 1 ? "complaint" : "complaints"} about
                  its messages
                </p>
                {messages.complaintNotes.map(({ at, id, note }) => (
                  <p key={id} className="type-body [overflow-wrap:anywhere]">
                    {note} <span className="type-help">{day(at)}</span>
                  </p>
                ))}
              </div>
            ) : null}
          </Part>
        </div>
        <Part title="Staff, phones and payout wallet">
          {opened.data ? (
            <Record
              businessId={businessId}
              mayLock={polices}
              record={opened.data}
            />
          ) : (
            <>
              <p className="type-help max-w-[60ch]">
                These name people and phone numbers. Opening them asks for your
                reason, which is recorded and shown to the business.
              </p>
              <div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAction("open");
                  }}
                >
                  Open the record
                </Button>
              </div>
            </>
          )}
          <ChangeError error={opened.error} />
        </Part>
        <Part title="Recent activity">
          {business.activity.length === 0 ? (
            <p className="type-help">
              Nobody at Omari has changed anything here.
            </p>
          ) : (
            <ol className="grid">
              {business.activity.map(({ action: done, at, by, id, reason }) => (
                <li
                  key={id}
                  className="grid gap-0.5 border-b border-secondary py-3 first:pt-0 last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <p className="type-body font-medium">{doneWord(done)}</p>
                    <p className="type-help">{when(at)}</p>
                  </div>
                  <p className="type-help [overflow-wrap:anywhere]">
                    {by ?? "Omari"}
                    {reason ? `: ${reason}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Part>
        {(business.status === "APPROVED" && polices) ||
        (unverified && may("verification.review")) ? (
          <section className="panel flex flex-wrap items-center justify-between gap-4">
            <div className="grid min-w-0 flex-1 basis-64 gap-1">
              <h2 className="type-section-title">
                {unverified
                  ? "Turn this business away"
                  : "Suspend this business"}
              </h2>
              <p className="type-help max-w-prose">
                {unverified
                  ? "It is not verified yet. It stops selling for good, and its owner reads your reason."
                  : "It stops selling and taking payments until you reinstate it. Nothing is deleted."}
              </p>
            </div>
            <Button
              variant="destructive-outline"
              onClick={() => {
                setAction(unverified ? "turn-away" : "suspend");
              }}
            >
              {unverified ? "Turn away" : "Suspend"}
            </Button>
          </section>
        ) : null}
      </RecordPage>

      {action === "open" ? (
        <ReasonDialog
          title="Why are you opening this record?"
          confirmLabel="Open the record"
          onClose={close}
          onConfirm={(reason) =>
            openRecord({ businessId, reason }).then(failed)
          }
        >
          You are about to see this business's staff, phones and payout wallet.
        </ReasonDialog>
      ) : null}
      {action === "paid" ? (
        <ReasonDialog
          title={`Record a month paid by ${business.name}?`}
          confirmLabel="Record the payment"
          label="How it was paid"
          onClose={close}
          onConfirm={(reason) =>
            recordPayment({ businessId, reason }).then(failed)
          }
        >
          For a month paid some other way than the payment page, such as a bank
          transfer. The open invoice, or a new one at the plan&apos;s price, is
          marked paid, and a suspended business has mobile money and messages
          back at once.
        </ReasonDialog>
      ) : null}
      {action === "days" ? (
        <GiveDays
          businessId={businessId}
          businessName={business.name}
          onClose={close}
        />
      ) : null}
      {action === "plan" ? (
        <MoveToPlan
          businessId={businessId}
          businessName={business.name}
          current={business.plan.id}
          onClose={close}
        />
      ) : null}
      {action === "texts" ? (
        <MonthlyTexts
          businessId={businessId}
          businessName={business.name}
          own={business.sms.own}
          texts={business.sms.allowance}
          onClose={close}
        />
      ) : null}
      {action === "credits" ? (
        <GrantSmsCredits
          businessId={businessId}
          businessName={business.name}
          onClose={close}
        />
      ) : null}
      {action === "stop" ? (
        <ReasonDialog
          title={`Stop ${business.name}'s messages to customers?`}
          confirmLabel="Stop its messages"
          destructive
          onClose={close}
          onConfirm={(reason) =>
            pauseMessages({ businessId, paused: true, reason }).then(failed)
          }
        >
          Messages it has started wait where they are, and it cannot start
          another. Receipts and selling are not changed. The business reads your
          reason.
        </ReasonDialog>
      ) : null}
      {action === "allow" ? (
        <ReasonDialog
          title={`Allow ${business.name}'s messages again?`}
          confirmLabel="Allow its messages"
          onClose={close}
          onConfirm={(reason) =>
            pauseMessages({ businessId, paused: false, reason }).then(failed)
          }
        >
          Messages that were waiting carry on from where they stopped, in the
          day.
        </ReasonDialog>
      ) : null}
      {action === "complaint" ? (
        <ReasonDialog
          title="Record a complaint about its messages"
          confirmLabel="Keep the complaint"
          help="Kept for people at Omari. The business does not see it."
          label="What was said, and by whom"
          onClose={close}
          onConfirm={(note) =>
            recordComplaint({ businessId, note }).then(failed)
          }
        >
          Kept against this business for Omari to see. It stops nothing by
          itself.
        </ReasonDialog>
      ) : null}
      {action === "suspend" ? (
        <ReasonDialog
          title={`Suspend ${business.name}?`}
          confirmLabel="Suspend"
          destructive
          onClose={close}
          onConfirm={(reason) =>
            setSuspended({ businessId, reason, suspended: true }).then(failed)
          }
        >
          Its phones stop selling and taking payments at their next contact. It
          can still read its records. Nothing is deleted.
        </ReasonDialog>
      ) : null}
      {action === "turn-away" ? (
        <ReasonDialog
          title={`Turn ${business.name} away?`}
          confirmLabel="Turn away"
          destructive
          onClose={close}
          onConfirm={(reason) =>
            decide({ businessId, kind: "reject", reason }).then(failed)
          }
        >
          This business is not verified yet. Turned away, it stops selling and
          taking payments for good, and its owner is shown your reason. It can
          still read its records.
        </ReasonDialog>
      ) : null}
      {action === "reinstate" ? (
        <ReasonDialog
          title={`Reinstate ${business.name}?`}
          confirmLabel="Reinstate"
          onClose={close}
          onConfirm={(reason) =>
            setSuspended({ businessId, reason, suspended: false }).then(failed)
          }
        >
          Its phones can sell and take payments again at once.
        </ReasonDialog>
      ) : null}
      {action === "confirm" ? (
        <Confirm
          title={`Change the owner of ${business.name}?`}
          confirmLabel="Confirm the change"
          onClose={close}
          onConfirm={() => confirmOwnerChange(businessId).then(failed)}
        >
          The owner asked to hand the business to a colleague. Confirm only
          after checking with the owner that they asked. The colleague becomes
          the owner and the owner becomes a manager.
        </Confirm>
      ) : null}
    </section>
  );
}
