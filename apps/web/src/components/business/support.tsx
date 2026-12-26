"use client";

import {
  newId,
  SUPPORT_TOPIC_WORDS,
  SUPPORT_TOPICS,
  type SupportTopic,
  zSupportRequest,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { Textarea } from "@/components/ui/textarea";
import {
  useAskSupportMutation,
  useSupportRequestsQuery,
} from "@/redux/business-api";

import { ChangeError, ListState, when } from "./shared";

/** Writing to Omari about anything, and reading what was answered. */
export function Support({ businessId }: { businessId: string }) {
  const id = useId();
  const asked = useSupportRequestsQuery(businessId, {
    refetchOnMountOrArgChange: true,
  });
  const [ask, asking] = useAskSupportMutation();
  const [topic, setTopic] = useState<SupportTopic>("PAYMENT");
  const [message, setMessage] = useState("");
  const [requestId, setRequestId] = useState(newId);
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = zSupportRequest.safeParse({
      id: requestId,
      message,
      topic,
    });
    if (!checked.success) {
      setProblem(`${checked.error.issues[0]?.message ?? "Say what is wrong"}.`);
      return;
    }
    setProblem(undefined);
    void ask({ businessId, request: checked.data }).then((result) => {
      if (result.error) return;
      setMessage("");
      setRequestId(newId());
    });
  };
  return (
    <section className="panel grid gap-5">
      <h2 className="type-section-title">Write to Omari</h2>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <ChangeError error={asking.error} />
        <Field className="sm:max-w-72">
          <FieldLabel htmlFor={`${id}-topic`}>What is it about?</FieldLabel>
          <SelectField
            id={`${id}-topic`}
            value={topic}
            onChange={(value) => {
              setTopic(value as SupportTopic);
            }}
          >
            {SUPPORT_TOPICS.map((value) => (
              <option key={value} value={value}>
                {SUPPORT_TOPIC_WORDS[value]}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field {...(problem ? { "data-invalid": true } : {})}>
          <FieldLabel htmlFor={`${id}-message`}>What is wrong?</FieldLabel>
          <Textarea
            id={`${id}-message`}
            rows={4}
            maxLength={1000}
            value={message}
            aria-invalid={problem ? true : undefined}
            onChange={(event) => {
              setMessage(event.target.value);
            }}
          />
          {problem ? <FieldError>{problem}</FieldError> : null}
        </Field>
        <div>
          <Button type="submit" disabled={asking.isLoading}>
            {asking.isLoading ? "Sending" : "Send"}
          </Button>
        </div>
      </form>
      <ListState
        error={asked.error}
        loading={asked.isLoading}
        onRetry={() => void asked.refetch()}
        skeleton={<ListSkeleton rows={3} end="badge" />}
      />
      <ul className="grid gap-3">
        {(asked.data ?? []).map((request) => (
          <li key={request.id} className="grid gap-2 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={request.reply ? "success" : "secondary"}>
                {request.reply ? "Answered" : "Waiting"}
              </Badge>
              <span className="type-help">
                {SUPPORT_TOPIC_WORDS[request.topic]}, {when(request.createdAt)}
              </span>
            </div>
            <p className="type-body [overflow-wrap:anywhere]">
              {request.message}
            </p>
            {request.reply ? (
              <p className="type-body rounded-control bg-primary-tint p-3 [overflow-wrap:anywhere]">
                {request.reply}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
