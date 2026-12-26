import { Check, Minus } from "lucide-react";
import { Fragment, type ReactNode, useId } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/*
 * Roles and what they allow, on both sides of Omari: the grid that sets
 * roles side by side, and the ticks that change one.
 */

export interface PermissionGroup {
  items: readonly { key: string; label: string }[];
  title: string;
}

export interface RoleColumn {
  actions: ReactNode;
  /** Said in place of the list where the role holds everything. */
  everything?: string;
  holds: (key: string) => boolean;
  key: string;
  name: string;
  note: string;
}

/** Whether a role holds a permission, said as well as drawn. */
function Holds({ yes }: { yes: boolean }) {
  return yes ? (
    <span className="mx-auto grid size-6 place-items-center rounded-full bg-success-tint text-success">
      <Check aria-hidden className="size-4" strokeWidth={2.5} />
      <span className="sr-only">Yes</span>
    </span>
  ) : (
    <span className="mx-auto grid size-6 place-items-center text-faint-foreground">
      <Minus aria-hidden className="size-4" />
      <span className="sr-only">No</span>
    </span>
  );
}

/**
 * Every permission against every role, so what one role has and another
 * lacks is read across a line. Where there is no room for the grid, each
 * role says what it opens.
 */
export function RoleGrid({
  groups,
  roles,
}: {
  groups: readonly PermissionGroup[];
  roles: readonly RoleColumn[];
}) {
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {roles.map((role) => {
          const held = groups
            .map((group) => ({
              ...group,
              items: group.items.filter((item) => role.holds(item.key)),
            }))
            .filter((group) => group.items.length > 0);
          return (
            <li key={role.key} className="list-line grid gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-0.5">
                  <h2 className="type-section-title [overflow-wrap:anywhere]">
                    {role.name}
                  </h2>
                  <p className="type-help">{role.note}</p>
                </div>
                {role.actions}
              </div>
              {role.everything ? (
                <p className="type-body">{role.everything}</p>
              ) : held.length === 0 ? (
                <p className="type-help">Opens nothing yet.</p>
              ) : (
                held.map((group) => (
                  <div key={group.title} className="grid gap-1.5">
                    <h3 className="type-help">{group.title}</h3>
                    <ul className="type-body grid gap-1.5">
                      {group.items.map((item) => (
                        <li key={item.key} className="flex gap-2">
                          <Check
                            aria-hidden
                            className="mt-0.5 size-4 flex-none text-success"
                          />
                          {item.label}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </li>
          );
        })}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-10 min-w-72 bg-card py-4 align-bottom">
              Permission
            </TableHead>
            {roles.map((role) => (
              <TableHead
                key={role.key}
                className="min-w-36 px-2 py-4 text-center align-top tracking-normal whitespace-normal normal-case"
              >
                <div className="grid h-full content-start justify-items-center gap-1">
                  <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                    {role.name}
                  </span>
                  <span className="type-help font-normal">{role.note}</span>
                  <div className="mt-1.5 flex min-h-8 items-center">
                    {role.actions}
                  </div>
                </div>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => (
            <Fragment key={group.title}>
              <TableRow className="h-auto border-0 bg-muted hover:bg-muted">
                <th
                  scope="colgroup"
                  colSpan={roles.length + 1}
                  className="p-0 text-left"
                >
                  <span className="type-help sticky left-0 inline-block px-4 py-2 font-semibold">
                    {group.title}
                  </span>
                </th>
              </TableRow>
              {group.items.map((item) => (
                <TableRow key={item.key} className="group/line">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-card px-4 py-2.5 text-left font-normal transition-colors group-hover/line:bg-surface-raised"
                  >
                    {item.label}
                  </th>
                  {roles.map((role) => (
                    <TableCell
                      key={role.key}
                      className="py-2.5 text-center align-middle"
                    >
                      <Holds yes={role.holds(item.key)} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** What a role or a person may do, ticked group by group. */
export function PermissionTicks({
  groups,
  held,
  onChange,
}: {
  groups: readonly PermissionGroup[];
  held: (key: string) => boolean;
  /** These are all to be on, or all off. */
  onChange: (keys: readonly string[], on: boolean) => void;
}) {
  const id = useId();
  const all = groups.flatMap((group) => group.items);
  return (
    <div className="grid gap-3">
      <p className="type-help" aria-live="polite">
        {all.filter((item) => held(item.key)).length} of {all.length} chosen
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {groups.map((group) => {
          const full = group.items.every((item) => held(item.key));
          return (
            <fieldset
              key={group.title}
              className="grid content-start gap-3 rounded-control border p-4"
            >
              <legend className="sr-only">{group.title}</legend>
              <div className="flex items-center justify-between gap-3">
                <p aria-hidden className="type-field-label">
                  {group.title}
                </p>
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  aria-label={`${full ? "Clear" : "Choose"} all: ${group.title}`}
                  onClick={() => {
                    onChange(
                      group.items.map((item) => item.key),
                      !full,
                    );
                  }}
                >
                  {full ? "Clear all" : "Choose all"}
                </Button>
              </div>
              {group.items.map((item) => (
                <div key={item.key} className="flex items-start gap-2">
                  <Checkbox
                    id={`${id}-${item.key}`}
                    className="mt-0.5"
                    checked={held(item.key)}
                    onCheckedChange={(on) => {
                      onChange([item.key], on);
                    }}
                  />
                  <Label
                    htmlFor={`${id}-${item.key}`}
                    className="min-w-0 font-normal"
                  >
                    {item.label}
                  </Label>
                </div>
              ))}
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
