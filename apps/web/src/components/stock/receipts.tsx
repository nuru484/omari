"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  DELIVERY_PAYMENT_WORDS,
  type MembershipView,
  Money,
  Quantity,
  type ReceiptView,
} from "@omari/core";
import Link from "next/link";
import { dayWord } from "@/lib/day";
import { PackageCheck, Printer } from "lucide-react";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { useState } from "react";

import { ListState, Pager, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useReceiptQuery, useReceiptsQuery } from "@/redux/stock-api";

import { amount, BranchSelect, cost, itemName, useBranch } from "./shared";

/** UI-SPEC 4.2 item 86: what came in, newest first. */
export function Receipts({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const [picked, setPicked] = useState("");
  const { name, open } = useBranch(me, picked);
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useReceiptsQuery({
    businessId,
    ...(picked ? { branchId: picked } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.receipts ?? [];
  const receives = can(me, "stock.receive") && me.status === "APPROVED";
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="sr-only">Stock receipts</h1>
        {receives ? (
          <ButtonLink href={`${base}/receipts/new`}>Receive stock</ButtonLink>
        ) : null}
      </div>
      <div className="list-filters grid gap-3">
        <BranchSelect
          all
          open={open}
          value={picked}
          onChange={(next) => {
            setPicked(next);
            setAfter(undefined);
          }}
        />
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? "No stock has been received yet."
            : undefined
        }
        skeleton={<PageBody of="stock/receipts" />}
      />
      <ul className="grid gap-3">
        {rows.map((row) => (
          <li key={row.id} className="list-line grid gap-1">
            <Link
              href={`${base}/receipts/${row.id}`}
              className="type-body font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
            >
              {row.supplier ?? "No supplier named"}
              {row.reference ? `, ${row.reference}` : ""}
            </Link>
            <p className="type-help line-clamp-2 [overflow-wrap:anywhere]">
              {row.lines} {row.lines === 1 ? "line" : "lines"} at{" "}
              {name(row.branchId)}, {dayWord(row.receivedOn)}
              {row.by ? `, by ${row.by}` : ""}
              {row.total && row.total !== "0" ? `, ${money(row.total)}` : ""}
            </p>
          </li>
        ))}
      </ul>
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the newest", more: "Older receipts" }}
        onPage={setAfter}
      />
    </section>
  );
}

/** A receipt's lines: what came in, and what the branch holds after each. */
/** "Batch LOT-7, last day 12 Mar 2027" or "Batch LOT-7, does not expire". */
const batchLine = (batch: { expiresOn: null | string; number: string }) =>
  `Batch ${batch.number}, ${
    batch.expiresOn ? `last day ${dayWord(batch.expiresOn)}` : "does not expire"
  }`;

export function ReceiptLines({ receipt }: { receipt: ReceiptView }) {
  const costs = receipt.lines.some((line) => "averageCost" in line);
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {receipt.lines.map((line) => (
          <li key={line.id} className="list-line grid gap-1">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {itemName(line)}
            </p>
            <p className="type-body [overflow-wrap:anywhere]">
              {amount(line.count, line.unit)}
              {line.cost
                ? ` at ${Money.format(Money.fromWire(line.cost))} each`
                : ", cost not given"}
            </p>
            {line.batch ? (
              <p className="type-help [overflow-wrap:anywhere]">
                {batchLine(line.batch)}
              </p>
            ) : null}
            <p className="type-help [overflow-wrap:anywhere]">
              Now {amount(line.onHand, line.baseUnit)} on hand
              {line.averageCost
                ? `, ${cost(line.averageCost)} each on average`
                : ""}
            </p>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Received</TableHead>
            <TableHead>Cost each</TableHead>
            <TableHead>On hand after</TableHead>
            {costs ? <TableHead>Average cost after</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {receipt.lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell className="max-w-[35%] whitespace-normal [overflow-wrap:anywhere]">
                {itemName(line)}
                {line.batch ? (
                  <span className="type-help block">
                    {batchLine(line.batch)}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {amount(line.count, line.unit)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {line.cost
                  ? Money.format(Money.fromWire(line.cost))
                  : "Not given"}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {amount(line.onHand, line.baseUnit)}
              </TableCell>
              {costs ? (
                <TableCell className="whitespace-nowrap">
                  {line.averageCost ? cost(line.averageCost) : "Not known"}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** UI-SPEC 4.2 item 86: one receipt as it was recorded. */
export function ReceiptRecord({
  me,
  receiptId,
}: {
  me: MembershipView;
  receiptId: string;
}) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const { name } = useBranch(me, "");
  const found = useReceiptQuery({ businessId, receiptId });
  const receipt = found.data;
  const total = Money.sum(
    (receipt?.lines ?? []).map((line) =>
      line.cost
        ? Money.times(Money.fromWire(line.cost), Quantity.fromWire(line.count))
        : Money.of(0n),
    ),
  );
  return (
    <section className="grid gap-4">
      <BackTo href={`${base}/receipts`} />
      {receipt ? (
        <div data-print-area="page" className="@container/main">
          <RecordPage
            icon={PackageCheck}
            title={receipt.supplier ?? "Stock received"}
            subtitle={dayWord(receipt.receivedOn)}
            actions={
              <Button
                variant="outline"
                onClick={() => {
                  window.print();
                }}
              >
                <Printer aria-hidden />
                Print or save as PDF
              </Button>
            }
            facts={[
              [
                "Supplier",
                receipt.supplierId ? (
                  <Link
                    key="supplier"
                    href={`/app/b/${businessId}/suppliers/${receipt.supplierId}`}
                    className="underline underline-offset-4"
                  >
                    {receipt.supplier}
                  </Link>
                ) : null,
              ],
              ["Invoice or waybill", receipt.reference],
              ["Total cost", total > 0n ? Money.format(total) : null],
              [
                "Paid",
                receipt.paid
                  ? `${Money.format(Money.fromWire(receipt.paid))}${receipt.paidBy ? `, ${DELIVERY_PAYMENT_WORDS[receipt.paidBy].toLowerCase()}` : ""}`
                  : null,
              ],
              ["Branch", name(receipt.branchId)],
              ["Recorded by", receipt.by],
              ["Recorded", when(receipt.receivedAt)],
              ["Note", receipt.note],
            ]}
          >
            <Part title="What came in">
              <ReceiptLines receipt={receipt} />
            </Part>
          </RecordPage>
        </div>
      ) : (
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="stock/receipts/:id" />}
        />
      )}
    </section>
  );
}
