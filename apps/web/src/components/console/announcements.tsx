"use client";

import {
  ANNOUNCEMENT_KINDS,
  ANNOUNCEMENT_WORDS,
  type AnnouncementKind,
  type AnnouncementRow,
  newId,
  zAnnouncementInput,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import {
  ChangeError,
  ConfirmButton,
  ListState,
  Pager,
} from "@/components/business/shared";
import { saved } from "@/components/edit-part";
import { PageBody } from "@/components/page-skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { usePageSize } from "@/hooks/use-page-size";
import { dayWord } from "@/lib/day";
import {
  useAnnouncementsQuery,
  usePlansQuery,
  usePublishAnnouncementMutation,
  useWithdrawAnnouncementMutation,
} from "@/redux/console-api";

import { when } from "./shared";

const people = (n: number) =>
  `${n.toLocaleString("en-GH")} ${n === 1 ? "person" : "people"}`;
const businesses = (n: number) =>
  `${n.toLocaleString("en-GH")} ${n === 1 ? "business" : "businesses"}`;

/** The last day it shows: its end is the first moment of the day after. */
const lastDay = (endsAt: string) =>
  new Date(Date.parse(endsAt) - 1).toISOString().slice(0, 10);

/** Writes one, from nothing or from an earlier one, and sends it at once. */
function Write({
  from,
  onClose,
}: {
  from: AnnouncementRow | null;
  onClose: () => void;
}) {
  const id = useId();
  const plans = usePlansQuery();
  const [publish, state] = usePublishAnnouncementMutation();
  // Pressed twice, it is published once.
  const [announcementId] = useState(newId);
  const [title, setTitle] = useState(from?.title ?? "");
  const [body, setBody] = useState(from?.body ?? "");
  const [kind, setKind] = useState<AnnouncementKind>(from?.kind ?? "INFO");
  const [planId, setPlanId] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [checked, setChecked] = useState(false);
  const read = zAnnouncementInput.safeParse({
    body,
    endsOn: endsOn || null,
    id: announcementId,
    kind,
    planId: planId || null,
    title,
  });
  const wrong = (field: string) =>
    checked && read.error?.issues.some((issue) => issue.path[0] === field);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (!read.success) return;
    void publish(read.data).then((result) => {
      if (!result.data) return;
      saved(`Sent to ${businesses(result.data.businesses)}`);
      onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent size="md">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New announcement</DialogTitle>
            <DialogDescription>
              It shows at once to everyone who works in these businesses: at the
              top of the web, as a message in the phone app, and in their
              notifications.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <div className="grid max-h-[55dvh] grid-cols-[minmax(0,1fr)] gap-5 overflow-x-hidden overflow-y-auto p-0.5 pr-1">
            <Field {...(wrong("title") ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-title`}>Title</FieldLabel>
              <Input
                placeholder="Planned work on Sunday morning"
                id={`${id}-title`}
                value={title}
                maxLength={120}
                autoComplete="off"
                aria-invalid={wrong("title") ? true : undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                }}
              />
              {wrong("title") ? (
                <FieldError>Write a title of 3 letters or more.</FieldError>
              ) : null}
            </Field>
            <Field {...(wrong("body") ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-body`}>Message</FieldLabel>
              <Textarea
                placeholder="Omari will be away from 2 to 3 on Sunday morning. You can still sell for cash on the phone app."
                id={`${id}-body`}
                value={body}
                rows={5}
                maxLength={1000}
                aria-invalid={wrong("body") ? true : undefined}
                onChange={(event) => {
                  setBody(event.target.value);
                }}
              />
              {wrong("body") ? (
                <FieldError>Write what they should know.</FieldError>
              ) : (
                <FieldDescription>
                  {body.length} of 1,000 letters.
                </FieldDescription>
              )}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field className="min-w-0">
                <FieldLabel htmlFor={`${id}-kind`}>What it is</FieldLabel>
                <SelectField
                  id={`${id}-kind`}
                  value={kind}
                  onChange={(next) => {
                    setKind(next as AnnouncementKind);
                  }}
                >
                  {ANNOUNCEMENT_KINDS.map((one) => (
                    <option key={one} value={one}>
                      {ANNOUNCEMENT_WORDS[one]}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Field className="min-w-0">
                <FieldLabel htmlFor={`${id}-plan`}>Who gets it</FieldLabel>
                <SelectField
                  id={`${id}-plan`}
                  value={planId}
                  onChange={setPlanId}
                >
                  <option value="">Every business</option>
                  {(plans.data?.plans ?? []).map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      On {plan.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>
            <Field {...(wrong("endsOn") ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-ends`}>
                Last day it shows (if you want)
              </FieldLabel>
              <DateField
                clearable
                id={`${id}-ends`}
                min={new Date().toISOString().slice(0, 10)}
                value={endsOn}
                onChange={setEndsOn}
              />
              <FieldDescription>
                Leave it empty to show it until you withdraw it, or for 90 days.
              </FieldDescription>
            </Field>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Publishing" : "Publish now"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const status = (row: AnnouncementRow) => {
  const ended = row.endsAt !== null && Date.parse(row.endsAt) <= Date.now();
  return (
    <Badge variant={row.withdrawnAt || ended ? "secondary" : "success"}>
      {row.withdrawnAt ? "Withdrawn" : ended ? "Ended" : "Showing"}
    </Badge>
  );
};
const audience = (row: AnnouncementRow) =>
  `${row.plan ? `On ${row.plan}` : "Every business"}, ${businesses(row.businesses)}`;
const until = (row: AnnouncementRow) =>
  row.withdrawnAt
    ? when(row.withdrawnAt)
    : row.endsAt
      ? dayWord(lastDay(row.endsAt))
      : "Withdrawn by hand";

/** What Omari has told its businesses, and writing the next one. */
export function AnnouncementList() {
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useAnnouncementsQuery({ ...(after ? { after } : {}), limit });
  const [withdraw] = useWithdrawAnnouncementMutation();
  const [writing, setWriting] = useState<"new" | AnnouncementRow>();
  const rows = found.data?.announcements ?? [];
  const actions = (row: AnnouncementRow) => (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        aria-label={`Copy ${row.title} as new`}
        onClick={() => {
          setWriting(row);
        }}
      >
        Copy as new
      </Button>
      {row.withdrawnAt ? null : (
        <ConfirmButton
          variant="destructive-outline"
          size="sm"
          aria-label={`Withdraw ${row.title}`}
          title="Withdraw this announcement?"
          ask="It disappears from the web, the phone app and everyone's notifications at once."
          confirmLabel="Withdraw it"
          onConfirm={async () => (await withdraw(row.id)).error}
        >
          Withdraw
        </ConfirmButton>
      )}
    </div>
  );
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Announcements</h1>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          What you want businesses to know: news, planned work or a problem. It
          shows on the web, in the phone app and in their notifications.
        </p>
        <Button
          onClick={() => {
            setWriting("new");
          }}
        >
          New announcement
        </Button>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "Nothing has been announced yet."
            : undefined
        }
        skeleton={<PageBody of="announcements" side="console" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[60rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-2">
                <div className="flex items-start justify-between gap-3">
                  <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                    {row.title}
                  </p>
                  {status(row)}
                </div>
                <p className="type-body line-clamp-3 [overflow-wrap:anywhere]">
                  {row.body}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  {ANNOUNCEMENT_WORDS[row.kind]}. {audience(row)}.{" "}
                  {when(row.createdAt)} by {row.createdBy}.
                  {row.withdrawnAt ? "" : ` Read by ${people(row.readers)}.`}
                </p>
                {actions(row)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[60rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Announcement</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>Shows until</TableHead>
                <TableHead className="text-right">Read by</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-2/5 max-w-0 whitespace-normal">
                    <p
                      className="line-clamp-2 font-medium [overflow-wrap:anywhere]"
                      title={row.title}
                    >
                      {row.title}
                    </p>
                    <p
                      className="type-help line-clamp-2 [overflow-wrap:anywhere]"
                      title={row.body}
                    >
                      {ANNOUNCEMENT_WORDS[row.kind]}. {row.body}
                    </p>
                  </TableCell>
                  <TableCell className="min-w-36 whitespace-normal">
                    {audience(row)}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <p className="whitespace-nowrap">{when(row.createdAt)}</p>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {row.createdBy}
                    </p>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {until(row)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.withdrawnAt ? "" : row.readers.toLocaleString("en-GH")}
                  </TableCell>
                  <TableCell>{status(row)}</TableCell>
                  <TableCell className="whitespace-normal">
                    {actions(row)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the newest", more: "Older" }}
        onPage={setAfter}
      />
      {writing ? (
        <Write
          from={writing === "new" ? null : writing}
          onClose={() => {
            setWriting(undefined);
          }}
        />
      ) : null}
    </section>
  );
}
