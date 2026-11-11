"use client";

import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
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

function Setting({ setting }: { setting: SettingRow }) {
  const id = useId();
  const [change, state] = useChangeSettingMutation();
  const [typed, setTyped] = useState(String(setting.value));
  const [problem, setProblem] = useState<string>();
  const changed = typed.trim() !== String(setting.value);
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
    void change({ key: setting.key, value });
  };
  return (
    <li className="grid gap-2 border-b pb-4">
      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <Field
          className="min-w-0 flex-1"
          {...(problem ? { "data-invalid": true } : {})}
        >
          <FieldLabel htmlFor={id}>{setting.description}</FieldLabel>
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            step={1}
            min={setting.min}
            max={setting.max}
            value={typed}
            aria-invalid={problem ? true : undefined}
            className="sm:max-w-40"
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
          {problem ? <FieldError>{problem}</FieldError> : null}
          <FieldDescription>
            <span className="type-identifier">{setting.key}</span>. From{" "}
            {setting.min} to {setting.max}; starts at {setting.default}.{" "}
            {setting.updatedAt
              ? `Changed ${when(setting.updatedAt)}.`
              : "Never changed."}
          </FieldDescription>
        </Field>
        <Button
          type="submit"
          variant="outline"
          disabled={!changed || state.isLoading}
        >
          {state.isLoading ? "Saving" : "Save"}
        </Button>
      </form>
      <ChangeError error={state.error} />
    </li>
  );
}

/** UI-SPEC 4.1 item 53: what the client may change without a release, each with what it does. */
export function PlatformSettings() {
  const settings = useSettingsQuery();
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title">Settings</h1>
        <p className="type-help max-w-[60ch]">
          Each change takes effect within half a minute and is recorded in the
          audit trail. A value outside its safe range is refused.
        </p>
      </div>
      <ListState
        error={settings.error}
        loading={settings.isLoading}
        onRetry={() => void settings.refetch()}
      />
      <ul className="grid gap-4">
        {(settings.data ?? []).map((setting) => (
          // Keyed by its value too, so a saved change shows as the new starting point.
          <Setting
            key={`${setting.key}=${String(setting.value)}`}
            setting={setting}
          />
        ))}
      </ul>
    </section>
  );
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function Entry({ entry }: { entry: AuditRow }) {
  const [open, setOpen] = useState(false);
  const detail = entry.before !== null || entry.after !== null;
  return (
    <li className="grid gap-2 border-b pb-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="type-identifier min-w-0 [overflow-wrap:anywhere]">
          {entry.action}
        </span>
        <Badge variant="outline">
          {entry.actorType === "OPERATOR"
            ? "Operator"
            : entry.actorType === "PERSON"
              ? "Merchant"
              : entry.actorType === "BANK_USER"
                ? "Bank"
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
      <h1 className="type-page-title">Audit</h1>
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
