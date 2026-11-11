"use client";

import { type BankBusinessRow, bankScopeWords } from "@omari/core";
import Link from "next/link";

import { errorCode, ListState, when } from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useBankBusinessesQuery, useBankBusinessQuery } from "@/redux/bank-api";

import { BankReportView } from "./report";

const day = (iso: string) => when(iso).split(",")[0] ?? "";
const months = (n: number) => (n === 12 ? "year" : `${String(n)} months`);

/** What a business let the bank see, in one line. */
export const termsWords = (
  row: Pick<BankBusinessRow, "historyMonths" | "scope">,
): string =>
  `${bankScopeWords(row.scope).title}, the last ${months(row.historyMonths)}`;

/** UI-SPEC 4.11 item 267: the businesses that authorise this bank, with the time each has left. */
export function BankBusinesses({ bank }: { bank: string }) {
  const found = useBankBusinessesQuery();
  const rows = found.data?.businesses ?? [];
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title">Businesses</h1>
        <p className="type-help max-w-prose">
          The businesses that have authorised {bank} to see their records on
          Omari. A business chooses this itself and can end it at any time. Each
          time you open one, its owner sees that you did.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? `No business authorises ${bank} at the moment.`
            : undefined
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.businessId} className="grid gap-1 border-b pb-3">
                <Link
                  href={`/bank/b/${row.businessId}`}
                  className="type-body font-semibold underline underline-offset-4 [overflow-wrap:anywhere]"
                >
                  {row.name}
                </Link>
                <p className="type-help">
                  {termsWords(row)}. Until {day(row.expiresAt)}.
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/5">Business</TableHead>
                <TableHead>You may see</TableHead>
                <TableHead>Until</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.businessId}>
                  <TableCell className="w-2/5 whitespace-normal [overflow-wrap:anywhere]">
                    <Link
                      href={`/bank/b/${row.businessId}`}
                      className="font-semibold underline underline-offset-4"
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {termsWords(row)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {day(row.expiresAt)}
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
 * UI-SPEC 4.11 items 268 and 270: one business, as far as it lets this
 * bank see. Once the business ends the authorisation, or its time runs
 * out, this says so and shows nothing.
 */
export function BankBusiness({ businessId }: { businessId: string }) {
  const found = useBankBusinessQuery(businessId);
  const refusal = errorCode(found.error);
  const back = (
    <p className="type-eyebrow print:hidden">
      <Link href="/bank" className="underline underline-offset-4">
        Businesses
      </Link>
    </p>
  );
  if (refusal === "BANK_ACCESS_ENDED" || refusal === "NOT_FOUND")
    return (
      <section className="grid gap-4">
        {back}
        <Alert variant="warning">
          <AlertTitle>
            {refusal === "BANK_ACCESS_ENDED"
              ? "Access to this business has ended"
              : "This business does not authorise your bank"}
          </AlertTitle>
          <AlertDescription>
            {refusal === "BANK_ACCESS_ENDED"
              ? "The business ended its authorisation, or its time ran out. Its records can no longer be seen. If you still need them, ask the business to authorise your bank again."
              : "Only a business that has authorised your bank appears here. Ask the business to authorise your bank from its Omari account."}
          </AlertDescription>
        </Alert>
      </section>
    );
  const business = found.data;
  return (
    <section className="grid gap-4">
      {back}
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {business ? (
        <>
          <div className="grid gap-1 print:hidden">
            <h1 className="type-page-title [overflow-wrap:anywhere]">
              {business.name}
            </h1>
            <p className="type-help max-w-prose">
              On Omari since {day(business.since)}. It lets you see:{" "}
              {termsWords(business)}, until {day(business.expiresAt)}.
            </p>
          </div>
          <BankReportView businessId={businessId} />
        </>
      ) : null}
    </section>
  );
}
