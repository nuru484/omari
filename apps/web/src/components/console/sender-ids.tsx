"use client";

import type { SenderIdQueueRow } from "@omari/core";

import { useState } from "react";

import { Confirm, ListState } from "@/components/business/shared";
import { Button } from "@/components/ui/button";
import {
  useDecideSenderIdMutation,
  useSenderIdQueueQuery,
} from "@/redux/console-api";

import { age, ReasonDialog } from "./shared";

/**
 * Sender names businesses have asked for, oldest first (design 7.20). A
 * name is registered with the SMS providers before it is approved here:
 * the networks drop messages from a name they do not know.
 */
export function SenderIdQueue() {
  const queue = useSenderIdQueueQuery();
  const [decide] = useDecideSenderIdMutation();
  const [asking, setAsking] = useState<{
    approve: boolean;
    row: SenderIdQueueRow;
  } | null>(null);
  const rows = queue.data?.queue ?? [];
  const send = (
    row: SenderIdQueueRow,
    approve: boolean,
    reason: null | string,
  ) =>
    decide({ approve, businessId: row.businessId, id: row.id, reason }).then(
      (result) => result.error,
    );
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title">Sender names</h1>
        <p className="type-help max-w-prose">
          A business asking for its text messages to come from its own name
          instead of Omari&apos;s. Register the name with Frog and Arkesel
          first, and approve it here only once both have accepted it.
          {queue.data?.more ? " The 50 that have waited longest." : ""}
        </p>
      </div>
      <ListState
        error={queue.error}
        loading={queue.isLoading}
        onRetry={() => void queue.refetch()}
        empty={
          queue.data && rows.length === 0
            ? "No sender name is waiting."
            : undefined
        }
      />
      {rows.length > 0 ? (
        <ul className="grid gap-3 sm:max-w-3xl">
          {rows.map((row) => (
            <li
              key={row.id}
              className="grid gap-3 rounded-control border bg-card p-4"
            >
              <div className="grid gap-1">
                <p className="type-identifier text-lg font-semibold">
                  {row.name}
                </p>
                <p className="type-body [overflow-wrap:anywhere]">
                  {row.businessName}
                </p>
                <p className="type-help">
                  Waiting {age(row.requestedAt)}.{" "}
                  {row.inUse
                    ? `It sends as ${row.inUse} now.`
                    : "It sends under the shared name now."}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  onClick={() => {
                    setAsking({ approve: true, row });
                  }}
                >
                  Approve
                </Button>
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => {
                    setAsking({ approve: false, row });
                  }}
                >
                  Refuse
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {asking?.approve ? (
        <Confirm
          title={`Approve ${asking.row.name}?`}
          confirmLabel="Approve the name"
          onClose={() => {
            setAsking(null);
          }}
          onConfirm={() => send(asking.row, true, null)}
        >
          {`${asking.row.businessName}'s messages will go out as ${asking.row.name} from now on. Do this only once Frog and Arkesel have both registered the name.`}
        </Confirm>
      ) : null}
      {asking && !asking.approve ? (
        <ReasonDialog
          title={`Refuse ${asking.row.name}?`}
          confirmLabel="Refuse the name"
          destructive
          onClose={() => {
            setAsking(null);
          }}
          onConfirm={(reason) => send(asking.row, false, reason)}
        >
          {`${asking.row.businessName} is told why, in your words, and can ask for another name.`}
        </ReasonDialog>
      ) : null}
    </section>
  );
}
