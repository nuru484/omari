"use client";

import { Cost, type MembershipView, Quantity } from "@omari/core";
import { useId } from "react";

import { NativeSelect } from "@/components/catalogue/shared";
import { Field, FieldLabel } from "@/components/ui/field";
import { useBranchesQuery } from "@/redux/business-api";

/** "36 piece": a quantity on the wire beside what it is counted in. */
export const amount = (wire: string, baseUnit: string) =>
  `${Quantity.format(Quantity.fromWire(wire))} ${baseUnit}`;

/** "GHS 4.17": a cost on the wire, to the pesewa. */
export const cost = (wire: string) => Cost.format(Cost.fromWire(wire));

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "12 Mar 2027": a date on the wire as YYYY-MM-DD, with no time of day to shift it. */
export function dayWord(date: string): string {
  const [year = "", month = "1", day = "1"] = date.split("-");
  return `${String(Number(day))} ${MONTHS[Number(month) - 1] ?? ""} ${year}`;
}

/** Today's date in Ghana, which keeps UTC, as YYYY-MM-DD. */
export const todayInGhana = (): string => new Date().toISOString().slice(0, 10);

/** A product with its variant, where it has one. */
export const itemName = (row: { product: string; variant: null | string }) =>
  row.variant ? `${row.product}, ${row.variant}` : row.product;

/**
 * The open branches a member may choose between, and the one chosen: the
 * first, until they pick another.
 */
export function useBranch(me: MembershipView, picked: string) {
  const branches = useBranchesQuery(me.businessId);
  const open = (branches.data ?? []).filter(
    (branch) => branch.status === "OPEN",
  );
  const branchId = picked || (open[0]?.id ?? "");
  return {
    branchId,
    name: (id: string) =>
      branches.data?.find((branch) => branch.id === id)?.name ?? "A branch",
    open,
  };
}

export function BranchSelect({
  all = false,
  onChange,
  open,
  value,
}: {
  /** Offers "All branches" first, for lists that span them. */
  all?: boolean;
  onChange: (branchId: string) => void;
  open: readonly { id: string; name: string }[];
  value: string;
}) {
  const id = useId();
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>Branch</FieldLabel>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        {all ? <option value="">All branches</option> : null}
        {open.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}
