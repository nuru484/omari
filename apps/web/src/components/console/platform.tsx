"use client";

import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton, Loading, PanelSkeleton } from "@/components/skeletons";
import { ListState } from "@/components/business/shared";
import { EditActions, saved } from "@/components/edit-part";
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
  type AuditRow,
  type SettingRow,
  useAuditQuery,
  useChangeSettingMutation,
  useSettingsQuery,
} from "@/redux/console-api";

import { Pager, when } from "./shared";

/** The settings by what they are about, each found by the start of its key. */
export const SETTING_GROUPS: {
  keys: readonly string[];
  label: string;
  slug: string;
}[] = [
  {
    keys: ["sms.sender_name_fee_ghs", "sms.own_account_fee_ghs"],
    label: "SMS fees",
    slug: "fees",
  },
  {
    keys: ["subscription.", "verification."],
    label: "Plans and sign-up",
    slug: "plans",
  },
  {
    keys: ["pay.", "sale.", "credit.", "wallet.", "ussd."],
    label: "Payments",
    slug: "payments",
  },
  { keys: ["sms."], label: "Text limits", slug: "texts" },
  {
    keys: ["sign_in.", "otp.", "limits.", "invitation."],
    label: "Sign-in and safety",
    slug: "safety",
  },
  // Last: whatever no other claims shows here rather than nowhere.
  { keys: [""], label: "Reconciliation", slug: "reconciliation" },
];

/** The settings of one group: those the groups before it do not claim. */
export function settingsIn<T extends { key: string }>(
  slug: string,
  settings: readonly T[],
): T[] {
  const claims = (row: T) =>
    SETTING_GROUPS.find(({ keys }) =>
      keys.some((key) => row.key.startsWith(key)),
    )?.slug;
  return settings.filter((row) => claims(row) === slug);
}

/** A value as it is read: an amount in cedis says so. */
const shown = (setting: SettingRow) =>
  /_(ghs|cedis)$/.test(setting.key)
    ? `GHS ${setting.value.toLocaleString("en-GH")}`
    : setting.value.toLocaleString("en-GH");

function Setting({ setting }: { setting: SettingRow }) {
  const id = useId();
  const [change, state] = useChangeSettingMutation();
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState(String(setting.value));
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = Number(typed);
    if (
      typed.trim() === "" ||
      !Number.isInteger(value) ||
      value < setting.min ||
      value > setting.max
    ) {
      setProblem(
        `Enter a whole number from ${String(setting.min)} to ${String(setting.max)}.`,
      );
      return;
    }
    setProblem(undefined);
    void change({ key: setting.key, value }).then((result) => {
      if (!result.error) saved("Setting changed");
    });
  };
  return (
    <li className="list-line grid gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="grid min-w-0 gap-1">
          <p className="type-body max-w-[65ch]">{setting.description}</p>
          <p className="type-help">
            {setting.updatedAt
              ? `Changed ${when(setting.updatedAt)}.`
              : "Never changed."}
          </p>
        </div>
        {editing ? null : (
          <div className="flex flex-none flex-col items-end gap-2 sm:flex-row sm:items-center sm:gap-4">
            <p className="text-base font-semibold whitespace-nowrap tabular-nums">
              {shown(setting)}
            </p>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Change: ${setting.description}`}
              onClick={() => {
                setEditing(true);
              }}
            >
              Change
            </Button>
          </div>
        )}
      </div>
      {editing ? (
        <form noValidate onSubmit={submit} className="grid gap-4">
          <Field
            className="sm:max-w-60"
            {...(problem ? { "data-invalid": true } : {})}
          >
            <FieldLabel htmlFor={id}>New value</FieldLabel>
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              autoFocus
              step={1}
              min={setting.min}
              max={setting.max}
              value={typed}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>
                From {setting.min.toLocaleString("en-GH")} to{" "}
                {setting.max.toLocaleString("en-GH")}. It started at{" "}
                {setting.default.toLocaleString("en-GH")}.
              </FieldDescription>
            )}
          </Field>
          <EditActions
            busy={state.isLoading}
            disabled={typed.trim() === String(setting.value)}
            error={state.error}
            onCancel={() => {
              setTyped(String(setting.value));
              setProblem(undefined);
              setEditing(false);
            }}
          />
        </form>
      ) : null}
    </li>
  );
}

/** UI-SPEC 4.1 item 53: what the client may change without a release, each with what it does. */
export function PlatformSettings({ slug }: { slug: string }) {
  const settings = useSettingsQuery();
  const group = SETTING_GROUPS.find((one) => one.slug === slug);
  const rows = settingsIn(slug, settings.data ?? []);
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Settings</h1>
      <p className="type-help max-w-[60ch]">
        Each change takes effect within half a minute and is recorded in the
        audit trail.
      </p>
      <ListState
        error={settings.error}
        loading={settings.isLoading}
        onRetry={() => void settings.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton>
              <ListSkeleton bare rows={slug === "fees" ? 2 : 5} end="button" />
            </PanelSkeleton>
          </Loading>
        }
      />
      {group && rows.length > 0 ? (
        <section className="panel grid gap-3">
          <h2 className="type-section-title">{group.label}</h2>
          <ul className="grid">
            {rows.map((setting) => (
              // Keyed by its value too, so a saved change shows as the new starting point.
              <Setting
                key={`${setting.key}=${String(setting.value)}`}
                setting={setting}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function Entry({ entry }: { entry: AuditRow }) {
  const [open, setOpen] = useState(false);
  const detail = entry.before !== null || entry.after !== null;
  return (
    <li className="list-line grid gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="type-identifier min-w-0 [overflow-wrap:anywhere]">
          {entry.action}
        </span>
        <Badge variant="outline">
          {entry.actorType === "OPERATOR"
            ? "Operator"
            : entry.actorType === "PERSON"
              ? "Merchant"
              : "System"}
        </Badge>
        <span className="type-help whitespace-nowrap">
          {when(entry.occurredAt)}
        </span>
      </div>
      <p className="type-help [overflow-wrap:anywhere]">
        {entry.resourceType}
        {entry.resourceId ? ` ${entry.resourceId}` : ""}
        {entry.businessId && entry.businessId !== entry.resourceId
          ? `, business ${entry.businessId}`
          : ""}
        {entry.actorId ? `, by ${entry.actorId}` : ""}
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
        <div className="grid gap-3 sm:grid-cols-2">
          {(["before", "after"] as const).map((side) => (
            <div key={side} className="grid min-w-0 gap-1">
              <p className="type-help">
                {side === "before" ? "Before" : "After"}
              </p>
              <pre className="type-identifier overflow-x-auto rounded-control border bg-muted p-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {entry[side] === null ? "Nothing" : pretty(entry[side])}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** UI-SPEC 4.1 item 57: everything recorded, by business, by who acted, and by what was done. */
export function AuditBrowser() {
  const id = useId();
  const [typed, setTyped] = useState({
    action: "",
    actorId: "",
    businessId: "",
  });
  const [filter, setFilter] = useState<{
    action?: string;
    actorId?: string;
    after?: string;
    businessId?: string;
  }>({});
  const [problem, setProblem] = useState<string>();
  const found = useAuditQuery(filter);
  const entries = found.data?.entries ?? [];

  const apply = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const action = typed.action.trim().toLowerCase();
    const actorId = typed.actorId.trim();
    const businessId = typed.businessId.trim();
    if (
      (businessId && !UUID.test(businessId)) ||
      (actorId && !UUID.test(actorId)) ||
      (action && !/^[a-z_.]+$/.test(action))
    ) {
      setProblem(
        "Paste a whole id for the business or the person, and type an action like business.approved.",
      );
      return;
    }
    setProblem(undefined);
    setFilter({
      ...(action ? { action } : {}),
      ...(actorId ? { actorId } : {}),
      ...(businessId ? { businessId } : {}),
    });
  };
  const field = (
    key: keyof typeof typed,
    label: string,
    placeholder: string,
  ) => (
    <Field className="min-w-0 sm:flex-1">
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        value={typed[key]}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setTyped((now) => ({ ...now, [key]: event.target.value }));
        }}
      />
    </Field>
  );

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Audit</h1>
      <form
        onSubmit={apply}
        noValidate
        className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
      >
        {field("businessId", "Business id", "From a business's address")}
        {field("actorId", "Who acted (id)", "An operator or a person")}
        {field("action", "Action starts with", "verification.")}
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && entries.length === 0
            ? "Nothing recorded matches."
            : undefined
        }
        skeleton={<ListSkeleton rows={8} />}
      />
      <ul className="grid gap-3">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ul>
      <Pager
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
