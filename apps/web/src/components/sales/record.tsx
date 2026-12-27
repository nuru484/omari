"use client";

import { PageBody } from "@/components/page-skeletons";
import {
  can,
  canStillReturn,
  Cost,
  flagWord,
  type MembershipView,
  methodWord,
  payoutWord,
  receiptSmsWord,
  Quantity,
  rateWord,
  refundWord,
  returnReasonWord,
  type SaleView,
} from "@omari/core";
import { useState } from "react";

import { Download, ReceiptText } from "lucide-react";
import { ShareLink } from "@/components/share-dialog";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { Confirm, ListState, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { useBranch } from "@/components/stock/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { useSaleQuery } from "@/redux/sales-api";

import { statusWord } from "./register";
import { ReturnDialog } from "./return";

const count = (wire: string) => Quantity.format(Quantity.fromWire(wire));

/** A sale's lines: on a phone a list, from a tablet up a table. */
function Lines({ sale }: { sale: SaleView }) {
  const costs = sale.lines.some((line) => "costSnapshot" in line);
  const off = sale.lines.some((line) => line.discount !== "0");
  const costEach = (wire: null | string | undefined) =>
    wire ? Cost.format(Cost.fromWire(wire)) : "Not known";
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {sale.lines.map((line) => (
          <li key={line.id} className="list-line grid gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="type-body min-w-0 font-semibold [overflow-wrap:anywhere]">
                {line.name}
              </p>
              <span className="type-body flex-none font-semibold">
                {money(line.lineTotal)}
              </span>
            </div>
            <p className="type-help [overflow-wrap:anywhere]">
              {count(line.count)} at {money(line.unitPrice)}
              {line.discount !== "0" ? `, ${money(line.discount)} off` : ""}
              {line.returned !== "0"
                ? `, ${count(line.returned)} came back`
                : ""}
              {costs ? `, cost ${costEach(line.costSnapshot)} a base unit` : ""}
            </p>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead className="w-2/5">Item</TableHead>
            <TableHead>How many</TableHead>
            <TableHead>Price</TableHead>
            {off ? <TableHead>Discount</TableHead> : null}
            {costs ? <TableHead>Cost a base unit</TableHead> : null}
            <TableHead className="text-right">Line total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sale.lines.map((line) => (
            <TableRow key={line.id}>
              <TableCell className="w-2/5 whitespace-normal [overflow-wrap:anywhere]">
                {line.name}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {count(line.count)}
                {line.returned !== "0" ? (
                  <span className="type-help block">
                    {count(line.returned)} came back
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {money(line.unitPrice)}
              </TableCell>
              {off ? (
                <TableCell className="whitespace-nowrap">
                  {line.discount !== "0" ? money(line.discount) : ""}
                </TableCell>
              ) : null}
              {costs ? (
                <TableCell className="whitespace-nowrap">
                  {costEach(line.costSnapshot)}
                </TableCell>
              ) : null}
              <TableCell className="text-right font-semibold whitespace-nowrap">
                {money(line.lineTotal)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/**
 * UI-SPEC 4.3 item 113: one sale, read-only. What was sold, how it was
 * paid and whether the provider confirmed the money, for whom, by whom,
 * and anything a person should look at.
 *
 * ponytail: linked stock movements and the return history join with
 * returns (build plan 3.6).
 */
export function SaleRecord({
  me,
  saleId,
}: {
  me: MembershipView;
  saleId: string;
}) {
  const { businessId } = me;
  const { name } = useBranch(me, "");
  const found = useSaleQuery({ businessId, saleId });
  const sale = found.data;
  const [returning, setReturning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const returns =
    can(me, "sale.return_within_limit") && me.status === "APPROVED";
  return (
    <section className="grid gap-4">
      <BackTo href={`/app/b/${businessId}/sales`} />
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="sales/:id" />}
      />
      {sale ? (
        <RecordPage
          icon={ReceiptText}
          title={money(sale.total)}
          badge={
            <Badge
              variant={sale.status === "COMPLETED" ? "success" : "secondary"}
            >
              {sale.status === "COMPLETED"
                ? "Completed"
                : statusWord(sale.status)}
            </Badge>
          }
          subtitle={when(sale.occurredAt)}
          actions={
            <>
              {sale.receiptPath ? (
                <>
                  <ButtonLink
                    href={sale.receiptPath}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open the receipt
                  </ButtonLink>
                  <div className="grid grid-cols-2 gap-2">
                    <ShareLink
                      link={`${window.location.origin}${sale.receiptPath}`}
                      name={`Receipt ${sale.number}`}
                      words={`Your receipt from ${me.name}`}
                    />
                    <Button
                      variant="outline"
                      onClick={() => {
                        setDownloading(true);
                      }}
                    >
                      <Download aria-hidden />
                      Download
                    </Button>
                  </div>
                </>
              ) : null}
              {returns && canStillReturn(sale) ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setReturning(true);
                  }}
                >
                  Take a return
                </Button>
              ) : null}
            </>
          }
          facts={[
            [
              "Sale",
              <span key="number" className="type-identifier">
                {sale.number}
              </span>,
            ],
            ["Branch", name(sale.branchId)],
            [
              "Sold by",
              sale.byCustomer ? "The customer, from your Shop QR" : sale.seller,
            ],
            ["Customer", sale.customer],
          ]}
          note={
            sale.receiptSms ? (
              <span
                className={
                  sale.receiptSms === "NO_CREDITS"
                    ? "font-semibold text-warning"
                    : undefined
                }
              >
                {receiptSmsWord(sale.receiptSms)}.
              </span>
            ) : null
          }
        >
          {sale.flags.length > 0 ? (
            <Alert variant="warning" folding={false}>
              <AlertTitle>This sale needs a look</AlertTitle>
              <AlertDescription>
                <ul className="grid gap-1">
                  {sale.flags.map((flag) => (
                    <li key={flag}>{flagWord(flag)}</li>
                  ))}
                </ul>
                {sale.flags.includes("LATE_AFTER_STOCKTAKE") ? (
                  <div className="mt-2 grid gap-2">
                    <p>
                      The count had already seen these goods gone, so the book
                      now has them gone twice. If the shelf holds more than the
                      book says, put the book right with an adjustment.
                    </p>
                    {can(me, "stock.adjust") ? (
                      <div>
                        <ButtonLink
                          variant="outline"
                          size="sm"
                          href={`/app/b/${businessId}/stock`}
                        >
                          Open Stock to adjust it
                        </ButtonLink>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
          <Part title="What was sold">
            {sale.kind === "AMOUNT_ONLY" ? (
              <p className="type-body max-w-prose [overflow-wrap:anywhere]">
                {sale.note ??
                  (sale.byCustomer
                    ? "An amount the customer typed and paid from your Shop QR."
                    : "A quick sale: an amount with no items.")}
              </p>
            ) : null}
            {sale.lines.length > 0 ? (
              <Lines sale={sale} />
            ) : (
              <p className="type-help max-w-prose">
                {sale.needsDetails
                  ? `No products are attached yet, so it has taken nothing from stock. Attach them from the phone: open ${sale.byCustomer ? "Shop QR, then the payment" : "the sale under Sales"}.`
                  : "It took nothing from stock."}
              </p>
            )}
            {sale.details ? (
              <p className="type-help [overflow-wrap:anywhere]">
                Products attached {when(sale.details.at)}
                {sale.details.by ? ` by ${sale.details.by}` : ""}. Stock left on
                the day of the sale.
              </p>
            ) : null}
          </Part>
          {sale.tax ? (
            <Part title="Tax">
              <ul className="grid gap-1">
                {sale.tax.parts.map((part) => (
                  <li
                    key={part.name}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="type-body min-w-0 [overflow-wrap:anywhere]">
                      {part.name}, {rateWord(part.rateBp)}
                    </span>
                    <span className="type-body flex-none">
                      {money(part.amount)}
                    </span>
                  </li>
                ))}
                <li className="flex items-baseline justify-between gap-3 border-t pt-1">
                  <span className="type-body font-semibold">Tax in all</span>
                  <span className="type-body flex-none font-semibold">
                    {money(sale.tax.total)}
                  </span>
                </li>
              </ul>
              <p className="type-help">
                {sale.tax.inclusive
                  ? "It is inside the prices: the total already holds it."
                  : "It was added on top of the prices, and is part of the total."}
              </p>
            </Part>
          ) : null}
          <Part title="How it was paid">
            {sale.tenders.length === 0 ? (
              <p className="type-help">There was nothing to pay.</p>
            ) : (
              <ul className="grid gap-3">
                {sale.tenders.map((tender) => (
                  <li key={tender.id} className="list-line grid gap-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="type-body min-w-0 font-semibold">
                        {methodWord(tender.method)}
                      </span>
                      <span className="type-body flex-none font-semibold">
                        {money(tender.amount)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={tender.verified ? "paid" : "secondary"}>
                        {tender.verified
                          ? "Confirmed"
                          : tender.status === "CONFIRMED"
                            ? "Recorded"
                            : tender.status === "PENDING"
                              ? "Waiting"
                              : "Given up"}
                      </Badge>
                      {tender.payout ? (
                        <span
                          className={
                            tender.payout.state === "PAID_OUT"
                              ? "type-help text-success font-semibold"
                              : "type-help"
                          }
                        >
                          {payoutWord(tender.payout.state)}
                          {tender.payout.at ? ` ${when(tender.payout.at)}` : ""}
                        </span>
                      ) : null}
                    </div>
                    {tender.reference ? (
                      <p className="type-help [overflow-wrap:anywhere]">
                        {tender.reference}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {sale.tenders.some((tender) => tender.verified) ? (
              <p className="type-help max-w-prose">
                Confirmed means the mobile money provider told Omari the
                customer paid. Paid out means that money has reached your
                wallet, which comes later. Recorded is the shop's own word.
              </p>
            ) : null}
          </Part>
          {sale.returns.length > 0 ? (
            <Part title="Returns">
              {sale.returns.length === 0 ? (
                <p className="type-help">Nothing has come back.</p>
              ) : (
                <ul className="grid gap-3">
                  {sale.returns.map((back) => (
                    <li key={back.id} className="list-line grid gap-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="type-body min-w-0 font-semibold">
                          {returnReasonWord(back.reason)}
                        </span>
                        <span className="type-body flex-none font-semibold">
                          {money(back.total)}
                        </span>
                      </div>
                      <p className="type-help [overflow-wrap:anywhere]">
                        {when(back.at)}
                        {back.by ? `, by ${back.by}` : ""}
                      </p>
                      {back.lines.map((line) => (
                        <p
                          key={line.saleLineId}
                          className="type-body [overflow-wrap:anywhere]"
                        >
                          {count(line.count)} x {line.name},{" "}
                          {line.made
                            ? line.restocked
                              ? "never made, its ingredients back in stock"
                              : "made to order, nothing back in stock"
                            : line.restocked
                              ? "back in stock"
                              : "damaged"}
                        </p>
                      ))}
                      <p className="type-help [overflow-wrap:anywhere]">
                        {back.refunds.length === 0
                          ? "Nothing to give back."
                          : back.refunds
                              .map(
                                (refund) =>
                                  `${refundWord(refund.method)}: ${money(refund.amount)}`,
                              )
                              .join(". ")}
                      </p>
                      {back.note ? (
                        <p className="type-help [overflow-wrap:anywhere]">
                          {back.note}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Part>
          ) : null}
          {downloading && sale.receiptPath ? (
            <Confirm
              title={`Download receipt ${sale.number}?`}
              confirmLabel="Download"
              onClose={() => {
                setDownloading(false);
              }}
              onConfirm={() => {
                const link = document.createElement("a");
                link.href = `${sale.receiptPath ?? ""}/pdf`;
                link.download = "";
                link.click();
                return Promise.resolve(undefined);
              }}
            >
              It is saved as a PDF with what was sold, what was paid and your
              shop&apos;s name.
            </Confirm>
          ) : null}
          {returning ? (
            <ReturnDialog
              businessId={businessId}
              managesReturns={can(me, "sale.return_any")}
              sale={sale}
              onClose={() => {
                setReturning(false);
              }}
            />
          ) : null}
        </RecordPage>
      ) : null}
    </section>
  );
}
