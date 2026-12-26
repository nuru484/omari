"use client";

import {
  SUPPORT_TOPIC_WORDS,
  type SupportQueueRow,
  zSupportReply,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { CardsSkeleton } from "@/components/skeletons";
import { ChangeError, ListState, when } from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  useAnswerSupportMutation,
  useSupportQueueQuery,
} from "@/redux/console-api";

function Request({ row }: { row: SupportQueueRow }) {
  const id = useId();
  const [answer, answering] = useAnswerSupportMutation();
  const [reply, setReply] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = zSupportReply.safeParse({ reply });
    setProblem(
      checked.success
        ? undefined
        : `${checked.error.issues[0]?.message ?? "Write an answer"}.`,
    );
    if (checked.success)
      void answer({
        businessId: row.businessId,
        id: row.id,
        reply: checked.data.reply,
      });
  };
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          href={`/console/businesses/${row.businessId}`}
          className="type-body font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
        >
          {row.businessName}
        </Link>
        <Badge variant="outline">{SUPPORT_TOPIC_WORDS[row.topic]}</Badge>
        <span className="type-help">
          {row.from}, {row.phone}, {when(row.createdAt)}
        </span>
      </div>
      <p className="type-body [overflow-wrap:anywhere]">{row.message}</p>
      {row.reply ? (
        <p className="type-body rounded-control bg-primary-tint p-3 [overflow-wrap:anywhere]">
          {row.reply}
        </p>
      ) : (
        <form noValidate onSubmit={submit} className="grid gap-3">
          <ChangeError error={answering.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={id}>Your answer</FieldLabel>
            <Textarea
              id={id}
              rows={3}
              maxLength={1000}
              value={reply}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReply(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <div>
            <Button type="submit" disabled={answering.isLoading}>
              {answering.isLoading ? "Sending" : "Send the answer"}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** What businesses have written to Omari: those waiting first, then the answered. */
export function SupportQueue() {
  const [answered, setAnswered] = useState(false);
  const queue = useSupportQueueQuery(answered, {
    refetchOnMountOrArgChange: true,
  });
  const rows = queue.data?.requests ?? [];
  return (
    <div className="grid gap-4">
      <h1 className="sr-only">Support</h1>
      <div className="flex gap-2">
        {[false, true].map((one) => (
          <Button
            key={String(one)}
            variant={one === answered ? "default" : "outline"}
            aria-pressed={one === answered}
            onClick={() => {
              setAnswered(one);
            }}
          >
            {one ? "Answered" : "Waiting"}
          </Button>
        ))}
      </div>
      <ListState
        error={queue.error}
        loading={queue.isLoading}
        onRetry={() => void queue.refetch()}
        empty={
          queue.data && rows.length === 0
            ? answered
              ? "Nothing answered yet."
              : "Nobody is waiting."
            : undefined
        }
        skeleton={<CardsSkeleton className="" count={3} />}
      />
      <ul className="grid gap-3">
        {rows.map((row) => (
          <Request key={row.id} row={row} />
        ))}
      </ul>
      {queue.data?.more ? <p className="type-help">The first 50.</p> : null}
    </div>
  );
}
