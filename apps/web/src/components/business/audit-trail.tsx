"use client";

import { PageBody } from "@/components/page-skeletons";
import type { AuditActorKind, AuditEntryView } from "@omari/core";

import { usePageSize } from "@/hooks/use-page-size";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuditTrailQuery } from "@/redux/business-api";

import { ListState, Pager, when } from "./shared";

/** What an entry says was done, in the business's own words. */
const WORDS: Record<string, string> = {
  "branch.changed": "Branch changed",
  "branch.closed": "Branch closed",
  "branch.created": "Branch added",
  "branch.saved": "First branch saved",
  "business.approved": "Business approved",
  "business.closed": "Business closed",
  "business.created": "Application started",
  "business.details_changed": "Business details changed",
  "business.in_review": "Review of the application started",
  "business.needs_info": "More information asked for",
  "business.reinstated": "Business reinstated",
  "business.rejected": "Application not approved",
  "business.submitted": "Application sent for review",
  "business.suspended": "Business suspended",
  "business.exported": "All records downloaded",
  "business.app_settings_changed": "Features changed",
  "business.branding_changed": "Logo or receipt details changed",
  "person.locked": "Sign-in locked by Omari",
  "person.unlocked": "Sign-in lock lifted by Omari",
  "business.tin_set": "TIN entered",
  "device.approved": "Phone approved",
  "invoice.issued": "Invoice issued",
  "invoice.voided": "Invoice cancelled",
  "statement.issued": "Business statement made",
  "quote.issued": "Quote issued",
  "supplier.added": "Supplier added",
  "supplier.archived": "Supplier archived",
  "supplier.changed": "Supplier changed",
  "supplier.restored": "Supplier in use again",
  "device.lost": "Phone marked as lost",
  "device.registered": "Phone put forward",
  "device.renamed": "Phone renamed",
  "device.revoked": "Phone removed",
  "merchant.profile_viewed": "Business summary viewed",
  "merchant.record_opened": "Business record opened",
  "ownership.transfer_cancelled": "Change of owner cancelled",
  "ownership.transfer_requested": "Change of owner asked for",
  "ownership.transferred": "Owner changed",
  "plan.business_moved": "Moved to another plan",
  "sms_allowance.changed": "Monthly texts changed",
  "subscription.paid": "Plan paid",
  "subscription.past_due": "Plan payment overdue",
  "subscription.payment_recorded": "Plan payment recorded by Omari",
  "subscription.renewed_free": "Free plan renewed",
  "subscription.suspended": "Mobile money and messages stopped: plan unpaid",
  "subscription.time_given": "Days of the plan given by Omari",
  "subscription.trial_started": "Free trial started",
  "sale.completed": "Sale completed",
  "sale.created": "Sale started",
  "sale.recorded": "Sale recorded",
  "support.answered": "Omari answered a support message",
  "staff.active": "Staff member brought back",
  "staff.changed": "Staff member changed",
  "staff.invitation_cancelled": "Invitation taken back",
  "staff.invited": "Staff member invited",
  "staff.joined": "Staff member joined",
  "staff.pin_reset": "PIN reset",
  "staff.pin_set": "PIN chosen",
  "staff.removed": "Staff member removed",
  "own_sms.purchase_started": "Own SMS account asked for",
  "own_sms.removed": "Own SMS account removed",
  "own_sms.saved": "Own SMS account added or changed",
  "own_sms.switched": "Own SMS account turned on or off",
  "sender_id.purchase_started": "Sender name to be paid for",
  "sender_id.requested": "Sender name asked for",
  "staff.photo_removed": "Staff photo removed",
  "staff.photo_set": "Staff photo changed",
  "staff.renamed_self": "Staff member changed their own name",
  "staff.suspended": "Staff member suspended",
  "verification.case_viewed": "Application opened",
  "verification.check_recorded": "Check recorded on the application",
  "verification.document_uploaded": "Document added to the application",
  "verification.document_viewed": "Verification document viewed",
  "verification.ghana_card_set": "Ghana Card number entered",
  "verification.ghana_card_viewed": "Ghana Card number viewed",
  "verification.wallet_confirmed": "Payout wallet confirmed",
  "verification.wallet_set": "Payout wallet entered",
};

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** camelCase, snake_case and dotted names as plain words. */
const plain = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[._]+/g, " ")
    .toLowerCase();

/** The words for an action; one nobody wrote words for reads as its own name. */
export const actionWords = (action: string): string =>
  WORDS[action] ?? sentence(plain(action));

const WHO_WORDS: Record<AuditActorKind, string> = {
  OMARI: "Omari",
  STAFF: "A member of staff",
  SYSTEM: "Omari, automatically",
};
export const whoWords = (actor: AuditEntryView["actor"]): string =>
  actor.name ?? WHO_WORDS[actor.kind];

/** A held value as words: codes such as STOCK_KEEPER read as "Stock keeper". */
export function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Nothing";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string")
    return /^[A-Z][A-Z_]+$/.test(value) ? sentence(plain(value)) : value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value))
    return value.length === 0 ? "None" : value.map(shown).join(", ");
  return JSON.stringify(value);
}

/** One side of a change, as a list of what was held. */
function Facts({ title, value }: { title: string; value: unknown }) {
  const rows =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.entries(value)
      : null;
  return (
    <div className="grid min-w-0 content-start gap-1">
      <p className="type-help font-semibold">{title}</p>
      {value === null ? (
        <p className="type-help">Nothing</p>
      ) : rows ? (
        <dl className="grid gap-1">
          {rows.map(([name, held]) => (
            <div key={name} className="flex flex-wrap gap-x-2">
              <dt className="type-help">{sentence(plain(name))}</dt>
              <dd className="type-body min-w-0 [overflow-wrap:anywhere]">
                {shown(held)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="type-body [overflow-wrap:anywhere]">{shown(value)}</p>
      )}
    </div>
  );
}

function Entry({ entry }: { entry: AuditEntryView }) {
  const [open, setOpen] = useState(false);
  const detail = entry.before !== null || entry.after !== null;
  return (
    <li className="list-line grid gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
          {actionWords(entry.action)}
        </span>
        {entry.actor.kind === "OMARI" ? (
          <Badge variant="warning">Omari</Badge>
        ) : null}
      </div>
      <p className="type-help [overflow-wrap:anywhere]">
        {whoWords(entry.actor)}, {when(entry.occurredAt)}
      </p>
      {entry.reason ? (
        <p className="type-body [overflow-wrap:anywhere]">
          Reason: {entry.reason}
        </p>
      ) : null}
      {detail ? (
        <div>
          <Button
            variant="link"
            size="sm"
            aria-expanded={open}
            onClick={() => {
              setOpen((now) => !now);
            }}
          >
            {open ? "Hide before and after" : "Show before and after"}
          </Button>
        </div>
      ) : null}
      {open ? (
        <div className="grid gap-3 rounded-control border bg-muted p-3 sm:grid-cols-2">
          <Facts title="Before" value={entry.before} />
          <Facts title="After" value={entry.after} />
        </div>
      ) : null}
    </li>
  );
}

const WHO: { label: string; value: AuditActorKind | undefined }[] = [
  { label: "Everyone", value: undefined },
  { label: "Your staff", value: "STAFF" },
  { label: "Omari", value: "OMARI" },
];
const WHAT: { label: string; value: string | undefined }[] = [
  { label: "Everything", value: undefined },
  { label: "Business", value: "business." },
  { label: "Application", value: "verification." },
  { label: "Staff", value: "staff." },
  { label: "Phones", value: "device." },
  { label: "Branches", value: "branch." },
  { label: "Sales", value: "sale." },
];

function Choices<T>({
  chosen,
  label,
  onChoose,
  options,
}: {
  chosen: T;
  label: string;
  onChoose: (value: T) => void;
  options: readonly { label: string; value: T }[];
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={label}
    >
      <span className="type-help w-12">{label}</span>
      {options.map((option) => (
        <Button
          key={option.label}
          size="sm"
          variant={option.value === chosen ? "default" : "outline"}
          aria-pressed={option.value === chosen}
          onClick={() => {
            onChoose(option.value);
          }}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

/**
 * UI-SPEC 4.1 item 43: everything recorded about the business, newest
 * first, with who did it. Omari's own reads of the business's records are
 * here too (design 3.6).
 */
export function AuditTrail({ businessId }: { businessId: string }) {
  const [filter, setFilter] = useState<{
    action?: string;
    after?: string;
    who?: AuditActorKind;
  }>({});
  const limit = usePageSize();
  const found = useAuditTrailQuery({ businessId, ...filter, limit });
  const entries = found.data?.entries ?? [];
  // A new filter starts again from the newest entry.
  const narrow = (change: { action?: string; who?: AuditActorKind }) => {
    const { after: _page, ...rest } = filter;
    setFilter({ ...rest, ...change });
  };
  const without = (key: "action" | "who") => {
    const { after: _page, [key]: _old, ...rest } = filter;
    setFilter(rest);
  };

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Audit trail</h1>
        <p className="type-help max-w-prose">
          What was changed in your business, when and by whom. It also shows
          each time someone at Omari opened your business&apos;s records.
          Nothing here can be edited or removed.
        </p>
      </div>
      <div className="grid gap-2">
        <Choices
          label="Who"
          options={WHO}
          chosen={filter.who}
          onChoose={(who) => {
            if (who) narrow({ who });
            else without("who");
          }}
        />
        <Choices
          label="What"
          options={WHAT}
          chosen={filter.action}
          onChoose={(action) => {
            if (action) narrow({ action });
            else without("action");
          }}
        />
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && entries.length === 0
            ? filter.action || filter.who
              ? "Nothing matches. Try everyone, or everything."
              : "Nothing has been recorded yet."
            : undefined
        }
        skeleton={<PageBody of="audit" />}
      />
      <ul className="grid gap-3">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
      <Pager
        shown={found.data?.entries.length ?? 0}
        after={filter.after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the newest", more: "Older entries" }}
        onPage={(after) => {
          const { after: _old, ...rest } = filter;
          setFilter(after ? { ...rest, after } : rest);
        }}
      />
    </section>
  );
}
