"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  type MembershipView,
  MOVEMENT_TYPES,
  type MovementType,
  type MovementView,
  Quantity,
} from "@omari/core";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useState } from "react";

import { ListState, Pager, when } from "@/components/business/shared";
import { SelectField } from "@/components/ui/select-field";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMovementsQuery } from "@/redux/stock-api";

import { BranchSelect, cost, itemName, useBranch } from "./shared";

const TYPE_WORDS: Record<MovementType, string> = {
  ADJUSTMENT: "Adjustment",
  EXPIRY_WRITE_OFF: "Expired, written off",
  OPENING: "Opening stock",
  RECEIPT: "Received",
  RECIPE_CONSUMPTION: "Used in a recipe",
  RETURN: "Returned",
  SALE: "Sold",
  STOCKTAKE: "Stocktake",
  TRANSFER_IN: "Transferred in",
  TRANSFER_OUT: "Transferred out",
};
export const movementWord = (type: MovementType): string => TYPE_WORDS[type];

/** A signed quantity: stock that came in carries a plus. */
export const signed = (wire: string) =>
  `${wire.startsWith("-") ? "" : "+"}${Quantity.format(Quantity.fromWire(wire))}`;

/**
 * UI-SPEC 4.2 item 85: every movement of stock, newest first, each with
 * what caused it. A receipt's movement opens the receipt.
 */
export function Movements({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/stock`;
  const variantId = useSearchParams().get("variantId") ?? undefined;
  const [picked, setPicked] = useState("");
  const { name, open } = useBranch(me, picked);
  const [type, setType] = useState<"" | MovementType>("");
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useMovementsQuery({
    businessId,
    ...(picked ? { branchId: picked } : {}),
    ...(type ? { type } : {}),
    ...(variantId ? { variantId } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.movements ?? [];
  const costs = rows.some((row) => "unitCost" in row);
  const one = variantId ? rows[0] : undefined;
  const source = (row: MovementView) =>
    row.sourceType === "receipt" ? (
      <Link
        href={`${base}/receipts/${row.sourceId}`}
        className="underline underline-offset-4"
      >
        Receipt
      </Link>
    ) : row.sourceType === "import" ? (
      "Import"
    ) : row.sourceType === "sale" ? (
      "Sale"
    ) : null;

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="type-page-title [overflow-wrap:anywhere]">
          {one ? `Movements of ${itemName(one)}` : "Stock movements"}
        </h1>
        <p className="type-help max-w-prose">
          Every time stock came in or went out. On hand is always the sum of
          these; nothing here can be changed.
        </p>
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
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-type`}>What happened</FieldLabel>
          <SelectField
            id={`${id}-type`}
            value={type}
            onChange={(next) => {
              setType(next as "" | MovementType);
              setAfter(undefined);
            }}
          >
            <option value="">Everything</option>
            {MOVEMENT_TYPES.map((option) => (
              <option key={option} value={option}>
                {TYPE_WORDS[option]}
              </option>
            ))}
          </SelectField>
        </Field>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0 ? "No stock has moved." : undefined
        }
        skeleton={<PageBody of="stock/movements" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-1">
                <p className="type-body line-clamp-2 [overflow-wrap:anywhere]">
                  <span className="font-semibold">{signed(row.quantity)}</span>{" "}
                  {itemName(row)}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  {TYPE_WORDS[row.type]} at {name(row.branchId)},{" "}
                  {when(row.occurredAt)}
                  {row.unitCost ? `, ${cost(row.unitCost)} each` : ""}
                </p>
                {source(row) ? (
                  <p className="type-help">{source(row)}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Change</TableHead>
                <TableHead>What happened</TableHead>
                <TableHead>Branch</TableHead>
                {costs ? <TableHead>Cost each</TableHead> : null}
                <TableHead>From</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">
                    {when(row.occurredAt)}
                  </TableCell>
                  <TableCell className="w-[36%] max-w-0 whitespace-normal">
                    <span
                      className="line-clamp-2 [overflow-wrap:anywhere]"
                      title={itemName(row)}
                    >
                      {itemName(row)}
                    </span>
                  </TableCell>
                  <TableCell className="font-semibold whitespace-nowrap">
                    {signed(row.quantity)}
                  </TableCell>
                  <TableCell>{TYPE_WORDS[row.type]}</TableCell>
                  <TableCell className="w-[20%] max-w-0 whitespace-normal">
                    <span
                      className="line-clamp-2 [overflow-wrap:anywhere]"
                      title={name(row.branchId)}
                    >
                      {name(row.branchId)}
                    </span>
                  </TableCell>
                  {costs ? (
                    <TableCell className="whitespace-nowrap">
                      {row.unitCost ? cost(row.unitCost) : ""}
                    </TableCell>
                  ) : null}
                  <TableCell>{source(row)}</TableCell>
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
        words={{ first: "Back to the newest", more: "Older movements" }}
        onPage={setAfter}
      />
    </section>
  );
}
