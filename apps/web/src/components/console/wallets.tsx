"use client";

import { Wallet } from "lucide-react";
import { localPhone, type PayerNetwork } from "@omari/core";
import { RecordSkeleton, TableSkeleton } from "@/components/skeletons";
import {
  BackTo,
  FactList,
  Part,
  RecordPage,
} from "@/components/business/detail";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { Confirm, ListState } from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useDecideWalletMutation,
  useWalletCaseQuery,
  useWalletQueueQuery,
} from "@/redux/console-api";

import { age, ReasonDialog, when } from "./shared";

const NETWORK_WORDS: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};

const CHECK_WORDS: Record<string, string> = {
  NAME_CHECK: "The network's name for the wallet",
  OPERATOR_REVIEW: "Omari's decision",
  OTP: "The code texted to the wallet",
};

/** UI-SPEC 4.4 item 152: wallet changes waiting for a person, oldest first, with their age. */
export function WalletQueue() {
  const queue = useWalletQueueQuery();
  const rows = queue.data?.queue ?? [];
  const more = queue.data?.more ?? false;
  const oldest = rows[0];
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Wallet changes</h1>
        <p className="type-help max-w-prose">
          A business asking to be paid out to a different wallet. Taking over a
          wallet is the most valuable theft here: check each one as if it were
          an attack.
          {oldest
            ? ` ${more ? `The ${String(rows.length)} that have waited longest.` : `${String(rows.length)} waiting.`} The oldest has waited ${age(oldest.since)}.`
            : ""}
        </p>
      </div>
      <ListState
        error={queue.error}
        loading={queue.isLoading}
        onRetry={() => void queue.refetch()}
        empty={
          queue.data && rows.length === 0
            ? "Nothing is waiting. Wallet changes appear here once the new wallet's code has come back."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={["Business", "New wallet", "Waiting"]}
            end="none"
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.accountId} className="list-line grid gap-1">
                <Link
                  href={`/console/wallets/${row.businessId}/${row.accountId}`}
                  className="type-body font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                >
                  {row.businessName}
                </Link>
                <p className="type-help">
                  To {NETWORK_WORDS[row.network]} {row.wallet}. Waiting{" "}
                  {age(row.since)}
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/5">Business</TableHead>
                <TableHead>New wallet</TableHead>
                <TableHead>Waiting</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.accountId}>
                  <TableCell className="w-2/5 whitespace-normal [overflow-wrap:anywhere]">
                    <Link
                      href={`/console/wallets/${row.businessId}/${row.accountId}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.businessName}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {NETWORK_WORDS[row.network]} {row.wallet}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {age(row.since)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
    </section>
  );
}

/** A label above its value: stacked on a phone, side by side where there is room. */
/**
 * UI-SPEC 4.4 item 153: one wallet change. The wallet in use and the one
 * asked for, in full, what was checked, the business's history of
 * changes, and the decision.
 */
export function WalletCase() {
  const { accountId, businessId } = useParams<{
    accountId: string;
    businessId: string;
  }>();
  const found = useWalletCaseQuery({ accountId, businessId });
  const [decide] = useDecideWalletMutation();
  const [asking, setAsking] = useState<"approve" | "reject">();
  const change = found.data;
  const open = change?.status === "PENDING_REVIEW";

  return (
    <section className="grid gap-5">
      <BackTo href="/console/wallets">Back to wallet changes</BackTo>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<RecordSkeleton facts={4} parts={3} />}
      />
      {change ? (
        <RecordPage
          icon={Wallet}
          title={change.businessName}
          badge={
            <Badge variant={open ? "warning" : "secondary"}>
              {open
                ? "Waiting for a decision"
                : change.status === "COOLING"
                  ? "Approved, cooling"
                  : change.status === "REJECTED"
                    ? "Rejected"
                    : change.status === "ACTIVE"
                      ? "In use"
                      : change.status === "CANCELLED"
                        ? "Cancelled by the owner"
                        : "Closed"}
            </Badge>
          }
          actions={
            <>
              {open ? (
                <>
                  <Button
                    onClick={() => {
                      setAsking("approve");
                    }}
                  >
                    Approve the change
                  </Button>
                  <Button
                    variant="destructive-outline"
                    onClick={() => {
                      setAsking("reject");
                    }}
                  >
                    Reject it
                  </Button>
                </>
              ) : null}
              <ButtonLink
                variant="outline"
                href={`/console/businesses/${change.businessId}`}
              >
                Open the business
              </ButtonLink>
            </>
          }
          facts={[
            ["Asked", when(change.since)],
            ["Owner's number", localPhone(change.ownerPhone)],
            [
              "Paid out to so far",
              `${String(change.history.accounts)} ${change.history.accounts === 1 ? "wallet" : "wallets"}`,
            ],
            ["Changes in 90 days", String(change.history.recentChanges)],
          ]}
          note={
            open
              ? "Approving starts the wait before payments go to the new wallet. The owner and the wallet in use are texted at once. Payments already started keep going to the old wallet."
              : null
          }
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Part title="The wallet in use">
              {change.current ? (
                <FactList
                  rows={[
                    ["Network", NETWORK_WORDS[change.current.network]],
                    ["Number", localPhone(change.current.msisdn)],
                    [
                      "Name on the network",
                      change.current.accountName ?? "Not recorded",
                    ],
                    [
                      "In use since",
                      change.current.since
                        ? when(change.current.since)
                        : "Not recorded",
                    ],
                  ]}
                />
              ) : (
                <p className="type-help">This business has no wallet in use.</p>
              )}
            </Part>
            <Part title="The wallet asked for">
              <FactList
                rows={[
                  ["Network", NETWORK_WORDS[change.network]],
                  ["Number", localPhone(change.msisdn)],
                  [
                    "Name on the network",
                    change.accountName ?? "The network gave none",
                  ],
                ]}
              />
            </Part>
          </div>

          <Part title="What was checked">
            <ul className="grid gap-3 sm:max-w-2xl">
              {change.checks.map((check, at) => (
                <li key={at} className="list-line grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="type-body font-semibold">
                      {CHECK_WORDS[check.kind] ?? check.kind}
                    </span>
                    <Badge variant={check.passed ? "success" : "warning"}>
                      {check.passed ? "Passed" : "Look closely"}
                    </Badge>
                  </div>
                  <p className="type-body [overflow-wrap:anywhere]">
                    {check.detail}
                  </p>
                  <p className="type-help">{when(check.at)}</p>
                </li>
              ))}
            </ul>
          </Part>

          {asking === "approve" ? (
            <Confirm
              title="Approve this wallet change?"
              confirmLabel="Approve"
              onClose={() => {
                setAsking(undefined);
              }}
              onConfirm={async () =>
                (
                  await decide({
                    accountId,
                    approve: true,
                    businessId,
                    reason: null,
                  })
                ).error
              }
            >
              After the waiting period, {change.businessName} is paid out to{" "}
              {NETWORK_WORDS[change.network]} {localPhone(change.msisdn)}.
            </Confirm>
          ) : null}
          {asking === "reject" ? (
            <ReasonDialog
              title="Reject this wallet change?"
              confirmLabel="Reject"
              destructive
              onClose={() => {
                setAsking(undefined);
              }}
              onConfirm={async (reason) =>
                (
                  await decide({
                    accountId,
                    approve: false,
                    businessId,
                    reason,
                  })
                ).error
              }
            >
              The wallet in use stays. The owner is shown the reason you give.
            </ReasonDialog>
          ) : null}
        </RecordPage>
      ) : null}
    </section>
  );
}
