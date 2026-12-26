"use client";

import { usePageSize } from "@/hooks/use-page-size";
import { BUSINESS_STATUSES, localPhone } from "@omari/core";
import { RecordSkeleton, TableSkeleton } from "@/components/skeletons";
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
        skeleton={
          <TableSkeleton
            columns={["Business", "Merchant code", "Sells", "Status", "Since"]}
            end="badge"
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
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
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead>Merchant code</TableHead>
                <TableHead>Sells</TableHead>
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

/** Where a business's paying stands, in a few words. */
function billingWords({
  paidThrough,
  status,
}: BusinessProfile["subscription"]): string {
  if (status === "CANCELLED") return "Ended: the business closed";
  if (!paidThrough) return "Trial starts at approval";
  const until = when(paidThrough);
  switch (status) {
    case "TRIAL":
      return `Trial until ${until}`;
    case "ACTIVE":
      return `Paid until ${until}`;
    case "PAST_DUE":
      return `Past due since ${until}`;
    case "SUSPENDED":
      return `Suspended: unpaid since ${until}`;
  }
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
  const givesCredits =
    me.data?.operator.permissions.includes("plan.manage") ?? false;
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const business = profile.data;
  const failed = (result: { error?: CallError }) => result.error;

  if (!business)
    return (
      <section className="grid gap-4">
        <h1 className="type-page-title">Business</h1>
        <ListState
          error={profile.error}
          loading={profile.isLoading}
          onRetry={() => void profile.refetch()}
          skeleton={<RecordSkeleton facts={6} parts={3} />}
        />
      </section>
    );

  const facts: [string, string][] = [
    ["Merchant code", business.merchantCode],
    ["Sells", categoryWord(business.category)],
    [
      "Registered",
      business.registration === "REGISTERED" ? "Registered" : "Not registered",
    ],
    ["On Omari since", when(business.createdAt)],
    ["Staff", String(business.staff)],
    ["Branches", String(business.branches)],
    ["Phones", String(business.phones)],
    ["Plan", business.plan.name],
    ["Billing", billingWords(business.subscription)],
    [
      "Monthly texts",
      `${business.sms.allowance.toLocaleString("en-GH")}${business.sms.own ? ", agreed for this business" : ", from its plan"}${business.sms.allowance > 0 ? `. ${business.sms.left.toLocaleString("en-GH")} left this month` : ""}`,
    ],
    [
      "Messages to customers",
      business.messages.stopped
        ? `Stopped by Omari on ${when(business.messages.stopped.at)}: ${business.messages.stopped.reason}`
        : "Allowed",
    ],
    ["Complaints about its messages", String(business.messages.complaints)],
  ];

  return (
    <section className="grid gap-4">
      <BackTo href="/console/businesses">Back to businesses</BackTo>
      <RecordPage
        title={business.name}
        badge={
          <Badge variant={statusVariant(business.status)}>
            {statusWord(business.status)}
          </Badge>
        }
        facts={facts}
      >
        <Part title="What you can do">
          <div className="flex flex-wrap gap-2">
            {business.status === "APPROVED" ? (
              <Button
                variant="destructive-outline"
                onClick={() => {
                  setAction("suspend");
                }}
              >
                Suspend
              </Button>
            ) : null}
            {/* A business trades before Omari has verified it (design 7.2). */}
            {["DRAFT", "IN_REVIEW", "NEEDS_INFO", "SUBMITTED"].includes(
              business.status,
            ) &&
            me.data?.operator.permissions.includes("verification.review") ? (
              <Button
                variant="destructive-outline"
                onClick={() => {
                  setAction("turn-away");
                }}
              >
                Turn away
              </Button>
            ) : null}
            {business.status === "SUSPENDED" ? (
              <Button
                onClick={() => {
                  setAction("reinstate");
                }}
              >
                Reinstate
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                setAction(business.messages.stopped ? "allow" : "stop");
              }}
            >
              {business.messages.stopped ? "Allow messages" : "Stop messages"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setAction("complaint");
              }}
            >
              Record a complaint
            </Button>
            {givesCredits && business.status === "APPROVED" ? (
              <Button
                variant="outline"
                onClick={() => {
                  setAction("credits");
                }}
              >
                Give SMS credits
              </Button>
            ) : null}
            {givesCredits ? (
              <Button
                variant="outline"
                onClick={() => {
                  setAction("texts");
                }}
              >
                Change monthly texts
              </Button>
            ) : null}
            {givesCredits ? (
              <Button
                variant="outline"
                onClick={() => {
                  setAction("plan");
                }}
              >
                Change plan
              </Button>
            ) : null}
            {givesCredits && business.subscription.status !== "CANCELLED" ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAction("paid");
                  }}
                >
                  Record a payment
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAction("days");
                  }}
                >
                  Give days
                </Button>
              </>
            ) : null}
            {business.ownerChangePending ? (
              <Button
                variant="outline"
                onClick={() => {
                  setAction("confirm");
                }}
              >
                Confirm the change of owner
              </Button>
            ) : null}
          </div>
        </Part>
        <Part title="Staff, phones and payout wallet">
          {opened.data ? (
            <Record
              businessId={businessId}
              mayLock={
                me.data?.operator.permissions.includes("merchant.suspend") ??
                false
              }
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
