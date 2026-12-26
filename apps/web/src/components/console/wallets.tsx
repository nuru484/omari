"use client";

import { PageBody } from "@/components/page-skeletons";
import { TriangleAlert, Wallet } from "lucide-react";
import {
  localPhone,
  type PayerNetwork,
  type WalletCaseView,
} from "@omari/core";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { Confirm, ListState } from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
        skeleton={<PageBody of="wallets" side="console" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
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
          <Table className="hidden @[50rem]/main:table">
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

/**
 * The wallet in use beside the one asked for, a line for each thing that
 * makes a wallet, so what differs is seen without looking back and forth.
 */
function Compare({ change }: { change: WalletCaseView }) {
  const { current } = change;
  const rows: [label: string, now: string, next: string][] = [
    [
      "Name on the network",
      current ? (current.accountName ?? "Not recorded") : "No wallet",
      change.accountName ?? "The network gave none",
    ],
    [
      "Number",
      current ? localPhone(current.msisdn) : "No wallet",
      localPhone(change.msisdn),
    ],
    [
      "Network",
      current ? NETWORK_WORDS[current.network] : "No wallet",
      NETWORK_WORDS[change.network],
    ],
  ];
  return (
    <Part title="What would change">
      <div className="overflow-hidden rounded-control border">
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="border-b bg-muted">
              <th className="w-[26%] max-sm:hidden">
                <span className="sr-only">Part of the wallet</span>
              </th>
              <th scope="col" className="type-table-header px-4 py-3">
                In use now
              </th>
              <th scope="col" className="type-table-header px-4 py-3">
                Asked for
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, now, next]) => (
              <tr
                key={label}
                className="border-b border-secondary align-top last:border-b-0"
              >
                <th
                  scope="row"
                  className="type-help px-4 py-3.5 font-normal max-sm:hidden"
                >
                  {label}
                </th>
                {[now, next].map((value, at) => (
                  <td key={at} className="px-4 py-3.5">
                    <span aria-hidden className="type-help block sm:hidden">
                      {label}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="type-body font-medium [overflow-wrap:anywhere]">
                        {value}
                      </span>
                      {at === 1 && current && now !== next ? (
                        <Badge variant="warning">Different</Badge>
                      ) : null}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current?.since ? (
        <p className="type-help">
          The wallet in use has been paid since {when(current.since)}.
        </p>
      ) : null}
    </Part>
  );
}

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
  const doubts = (change?.checks ?? []).filter(({ passed }) => !passed);

  return (
    <section className="grid gap-5">
      <BackTo href="/console/wallets" />
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="wallets/:id/:id" side="console" />}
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
            </>
          }
          facts={[
            ["Asked", when(change.since)],
            ["Owner", change.ownerName ?? "No name given"],
            ["Owner's number", localPhone(change.ownerPhone)],
            [
              "Paid out to so far",
              `${String(change.history.accounts)} ${change.history.accounts === 1 ? "wallet" : "wallets"}`,
            ],
            ["Changes in 90 days", String(change.history.recentChanges)],
            [
              "Business",
              <Link
                key="business"
                href={`/console/businesses/${change.businessId}`}
                className="underline underline-offset-4"
              >
                Open its record
              </Link>,
            ],
          ]}
          note={
            open
              ? "Approving starts the wait before payments go to the new wallet. The owner and the wallet in use are texted at once. Payments already started keep going to the old wallet."
              : null
          }
        >
          {open && doubts.length > 0 ? (
            <section className="flex items-start gap-3 rounded-[14px] bg-warning-tint px-5 py-4">
              <TriangleAlert
                aria-hidden
                className="mt-0.5 size-5 flex-none text-warning"
              />
              <div className="grid min-w-0 gap-0.5">
                <h2 className="type-body font-semibold">
                  Look closely before you approve
                </h2>
                {doubts.map(({ at, detail }) => (
                  <p key={at} className="type-body [overflow-wrap:anywhere]">
                    {detail} Call the owner on the number here, not the new one.
                  </p>
                ))}
              </div>
            </section>
          ) : null}
          <Compare change={change} />
          <Part title="What was checked">
            <ul className="grid">
              {change.checks.map((check, at) => (
                <li
                  key={at}
                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-secondary py-3.5 first:pt-0 last:border-b-0 last:pb-0"
                >
                  <div className="grid min-w-0 flex-1 basis-64 gap-0.5">
                    <p className="type-body font-medium">
                      {CHECK_WORDS[check.kind] ?? check.kind}
                    </p>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {check.detail} {when(check.at)}
                    </p>
                  </div>
                  <Badge variant={check.passed ? "success" : "warning"}>
                    {check.passed ? "Passed" : "Look closely"}
                  </Badge>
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
              {NETWORK_WORDS[change.network]} {localPhone(change.msisdn)}
              {change.accountName ? `, held by ${change.accountName}` : ""}.
              {doubts.length > 0
                ? " One of its checks did not pass: approve only if you have spoken to the owner."
                : ""}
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
