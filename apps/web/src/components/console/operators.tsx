"use client";

import { usePageSize } from "@/hooks/use-page-size";
import { OPERATOR_PERMISSIONS, type OperatorPermission } from "@omari/core";
import { Check, Lock, Minus } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

import { Face } from "@/components/face";
import { TableSkeleton } from "@/components/skeletons";
import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
} from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type OperatorRow,
  type RoleRow,
  useChangeOperatorMutation,
  useCreateOperatorMutation,
  useDeleteRoleMutation,
  useOperatorsQuery,
  useRolesQuery,
  useSaveRoleMutation,
} from "@/redux/console-api";

import { Pager } from "./shared";

const STATUS_WORDS: Record<OperatorRow["status"], string> = {
  ACTIVE: "Active",
  DEACTIVATED: "Deactivated",
  INVITED: "Invited",
};

/** What each permission lets an operator do, by the part of Omari it opens (UI-SPEC item 56). */
export const PERMISSION_GROUPS: readonly {
  permissions: readonly (readonly [OperatorPermission, string])[];
  title: string;
}[] = [
  {
    permissions: [
      ["merchant.read", "Open a business's record"],
      ["merchant.suspend", "Suspend and reinstate a business"],
      ["verification.review", "Check new businesses and owner changes"],
      ["wallet.review", "Review payout wallet changes"],
      ["sender.review", "Approve or refuse SMS sender names"],
    ],
    title: "Businesses",
  },
  {
    permissions: [
      ["payment.reconcile", "Run reconciliation and read its findings"],
      ["payment.resolve", "Resolve payment exceptions"],
      ["refund.initiate", "Start a provider refund"],
    ],
    title: "Payments",
  },
  {
    permissions: [
      ["plan.manage", "Change plans and prices"],
      ["settings.manage", "Change platform settings"],
      ["legal.publish", "Publish the terms and privacy notice"],
    ],
    title: "Omari itself",
  },
  {
    permissions: [
      ["operator.manage", "Manage operators and roles"],
      ["audit.read", "Read the audit trail"],
    ],
    title: "Team and records",
  },
];

function RoleChoice({
  onChange,
  roles,
  value,
}: {
  onChange: (roleId: string) => void;
  roles: readonly RoleRow[];
  value: string;
}) {
  const id = useId();
  return (
    <fieldset className="grid gap-2">
      <legend className="type-field-label mb-2">Role</legend>
      <RadioGroup
        value={value}
        onValueChange={(roleId) => {
          onChange(roleId as string);
        }}
      >
        {roles.map((role) => (
          <div key={role.id} className="flex items-center gap-2">
            <RadioGroupItem id={`${id}-${role.id}`} value={role.id} />
            <Label
              htmlFor={`${id}-${role.id}`}
              className="min-w-0 [overflow-wrap:anywhere]"
            >
              {role.name}
            </Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

function CreateOperator({
  onClose,
  roles,
}: {
  onClose: () => void;
  roles: readonly RoleRow[];
}) {
  const id = useId();
  const [create, state] = useCreateOperatorMutation();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [roleId, setRoleId] = useState("");
  const [problem, setProblem] = useState<string>();
  const link = state.data
    ? `${window.location.origin}/console/setup?token=${state.data.setupToken}`
    : null;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.includes("@") || name.trim().length < 2 || !roleId) {
      setProblem("Enter their email and name, and choose a role.");
      return;
    }
    setProblem(undefined);
    void create({ email: email.trim(), name: name.trim(), roleId });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        {link ? (
          <div className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Give them this link</DialogTitle>
              <DialogDescription>
                They choose a password with it, within seven days. It works once
                and is shown only now.
              </DialogDescription>
            </DialogHeader>
            <p className="type-identifier rounded-control border bg-muted p-3 select-all [overflow-wrap:anywhere]">
              {link}
            </p>
            <DialogFooter>
              <DialogClose render={<Button />}>Done</DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Add an operator</DialogTitle>
              <DialogDescription>
                You get a link to pass on. They choose their own password with
                it.
              </DialogDescription>
            </DialogHeader>
            <ChangeError error={state.error} />
            <Field>
              <FieldLabel htmlFor={`${id}-email`}>Work email</FieldLabel>
              <Input
                placeholder="ama@example.com"
                id={`${id}-email`}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                placeholder="Abena Boateng"
                id={`${id}-name`}
                autoComplete="off"
                maxLength={80}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </Field>
            <RoleChoice roles={roles} value={roleId} onChange={setRoleId} />
            {problem ? <FieldError>{problem}</FieldError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                Cancel
              </DialogClose>
              <Button type="submit" disabled={state.isLoading}>
                {state.isLoading ? "Adding" : "Add operator"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChangeRole({
  onClose,
  operator,
  roles,
}: {
  onClose: () => void;
  operator: OperatorRow;
  roles: readonly RoleRow[];
}) {
  const [change, state] = useChangeOperatorMutation();
  const [roleId, setRoleId] = useState(operator.roleId);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void change({
              active: operator.status !== "DEACTIVATED",
              id: operator.id,
              roleId,
            }).then((result) => {
              if (!result.error) onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Change {operator.name}&apos;s role
            </DialogTitle>
            <DialogDescription>{operator.email}</DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <RoleChoice roles={roles} value={roleId} onChange={setRoleId} />
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COLUMNS = ["Name", "Role", "Status", "Signs in with", "Actions"] as const;

type OperatorAction =
  { kind: "create" } | { kind: "role" | "toggle"; operator: OperatorRow };

/** UI-SPEC 4.1 item 55: who works the console. Nobody changes themselves. */
export function Operators({ me }: { me: string }) {
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const operators = useOperatorsQuery({ ...(after ? { after } : {}), limit });
  const roles = useRolesQuery();
  const [change] = useChangeOperatorMutation();
  const [action, setAction] = useState<OperatorAction | null>(null);
  const close = () => {
    setAction(null);
  };
  const failed = (result: { error?: CallError }) => result.error;
  const rows = operators.data?.operators ?? [];
  const nameOf = (operator: OperatorRow) =>
    `${operator.name}${operator.id === me ? " (you)" : ""}`;
  const signsIn = (operator: OperatorRow) =>
    operator.twoFactor ? "Password and authenticator" : "Password only";
  const standing = (operator: OperatorRow) => (
    <Badge
      variant={
        operator.status === "ACTIVE"
          ? "success"
          : operator.status === "INVITED"
            ? "warning"
            : "secondary"
      }
    >
      {STATUS_WORDS[operator.status]}
    </Badge>
  );
  const actions = (operator: OperatorRow) =>
    operator.id === me ? (
      // Nobody changes their own role: their own record is elsewhere.
      <ButtonLink variant="ghost" size="sm" href="/console/profile">
        Your profile
      </ButtonLink>
    ) : (
      <div className="flex flex-wrap gap-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAction({ kind: "role", operator });
          }}
        >
          Change role
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={
            operator.status === "DEACTIVATED" ? "" : "text-destructive"
          }
          onClick={() => {
            setAction({ kind: "toggle", operator });
          }}
        >
          {operator.status === "DEACTIVATED" ? "Reactivate" : "Deactivate"}
        </Button>
      </div>
    );

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Operators</h1>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          The people who work the console. What each may do comes from their
          role.
        </p>
        <Button
          onClick={() => {
            setAction({ kind: "create" });
          }}
        >
          Add an operator
        </Button>
      </div>
      <ListState
        error={operators.error}
        loading={operators.isLoading}
        onRetry={() => void operators.refetch()}
        skeleton={
          <TableSkeleton columns={COLUMNS} rows={5} end="badge" thumb="round" />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((operator) => (
              <li key={operator.id} className="list-line grid gap-3">
                <div className="flex items-center gap-3">
                  <Face name={operator.name} photoUrl={operator.photoUrl} />
                  <div className="grid min-w-0">
                    <p className="type-body font-semibold [overflow-wrap:anywhere]">
                      {nameOf(operator)}
                    </p>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {operator.email}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {standing(operator)}
                  <span className="type-body">{operator.roleName}</span>
                  <span className="type-help">{signsIn(operator)}</span>
                </div>
                <div className="-ml-2.5">{actions(operator)}</div>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                {COLUMNS.map((column) => (
                  <TableHead key={column}>{column}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((operator) => (
                <TableRow key={operator.id}>
                  <TableCell className="max-w-[40%]">
                    <div className="cell-media">
                      <Face
                        name={operator.name}
                        photoUrl={operator.photoUrl}
                        className="size-9 text-sm"
                      />
                      <div className="min-w-0">
                        <p
                          title={operator.name}
                          className="line-clamp-1 font-medium whitespace-normal [overflow-wrap:anywhere]"
                        >
                          {nameOf(operator)}
                        </p>
                        <p
                          title={operator.email}
                          className="type-help line-clamp-1 whitespace-normal [overflow-wrap:anywhere]"
                        >
                          {operator.email}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                    {operator.roleName}
                  </TableCell>
                  <TableCell>{standing(operator)}</TableCell>
                  <TableCell>{signsIn(operator)}</TableCell>
                  <TableCell>
                    <div className="-ml-2.5">{actions(operator)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      <Pager
        shown={rows.length}
        after={after}
        busy={operators.isFetching}
        next={operators.data?.next}
        words={{ first: "Back to the first", more: "More operators" }}
        onPage={setAfter}
      />

      {action?.kind === "create" ? (
        <CreateOperator roles={roles.data ?? []} onClose={close} />
      ) : null}
      {action?.kind === "role" ? (
        <ChangeRole
          operator={action.operator}
          roles={roles.data ?? []}
          onClose={close}
        />
      ) : null}
      {action?.kind === "toggle" ? (
        <Confirm
          title={
            action.operator.status === "DEACTIVATED"
              ? `Reactivate ${action.operator.name}?`
              : `Deactivate ${action.operator.name}?`
          }
          confirmLabel={
            action.operator.status === "DEACTIVATED"
              ? "Reactivate"
              : "Deactivate"
          }
          destructive={action.operator.status !== "DEACTIVATED"}
          onClose={close}
          onConfirm={() =>
            change({
              active: action.operator.status === "DEACTIVATED",
              id: action.operator.id,
              roleId: action.operator.roleId,
            }).then(failed)
          }
        >
          {action.operator.status === "DEACTIVATED"
            ? "They can sign in to the console again."
            : "They are signed out at once and cannot sign in until reactivated. What they did stays in the audit trail."}
        </Confirm>
      ) : null}
    </section>
  );
}

function RoleDialog({
  onClose,
  role,
}: {
  onClose: () => void;
  role: null | RoleRow;
}) {
  const id = useId();
  const [save, state] = useSaveRoleMutation();
  const [name, setName] = useState(role?.name ?? "");
  const [permissions, setPermissions] = useState<OperatorPermission[]>(
    role?.permissions ?? [],
  );
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setProblem("Give the role a name.");
      return;
    }
    setProblem(undefined);
    void save({
      name: name.trim(),
      permissions,
      ...(role ? { id: role.id } : {}),
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {role ? `Edit ${role.name}` : "Add a role"}
            </DialogTitle>
            <DialogDescription>
              A role opens only what is ticked. Operators holding it get the
              change at their next request.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Support team"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <p className="type-help" aria-live="polite">
            {permissions.length} of {OPERATOR_PERMISSIONS.length} permissions
            chosen
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {PERMISSION_GROUPS.map((group) => {
              const all = group.permissions.map(([permission]) => permission);
              const held = all.filter((one) => permissions.includes(one));
              const full = held.length === all.length;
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
                        setPermissions((now) => [
                          ...now.filter((one) => !all.includes(one)),
                          ...(full ? [] : all),
                        ]);
                      }}
                    >
                      {full ? "Clear all" : "Choose all"}
                    </Button>
                  </div>
                  {group.permissions.map(([permission, words]) => (
                    <div key={permission} className="flex items-start gap-2">
                      <Checkbox
                        id={`${id}-${permission}`}
                        className="mt-0.5"
                        checked={permissions.includes(permission)}
                        onCheckedChange={(on) => {
                          setPermissions((now) =>
                            on
                              ? [...now, permission]
                              : now.filter((kept) => kept !== permission),
                          );
                        }}
                      />
                      <Label
                        htmlFor={`${id}-${permission}`}
                        className="min-w-0 font-normal"
                      >
                        {words}
                      </Label>
                    </div>
                  ))}
                </fieldset>
              );
            })}
          </div>
          {problem ? <FieldError>{problem}</FieldError> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type RoleAction =
  { kind: "delete"; role: RoleRow } | { kind: "edit"; role: null | RoleRow };

const people = (role: RoleRow) =>
  `${String(role.operators)} ${role.operators === 1 ? "operator" : "operators"}`;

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
 * UI-SPEC 4.1 item 56: every permission against every role, so what one
 * role has and another lacks is read across a line. Where there is no room
 * for the grid, each role says what it opens.
 */
export function Roles() {
  const found = useRolesQuery();
  const [remove] = useDeleteRoleMutation();
  const [action, setAction] = useState<null | RoleAction>(null);
  const close = () => {
    setAction(null);
  };
  const roles = found.data ?? [];
  const holds = (role: RoleRow, permission: OperatorPermission) =>
    role.system || role.permissions.includes(permission);
  const actions = (role: RoleRow) =>
    role.system ? (
      <span className="type-help inline-flex items-center gap-1.5">
        <Lock aria-hidden className="size-3.5" />
        Built in
      </span>
    ) : (
      <div className="flex flex-wrap gap-1">
        <Button
          variant="outline"
          size="sm"
          aria-label={`Edit ${role.name}`}
          onClick={() => {
            setAction({ kind: "edit", role });
          }}
        >
          Edit
        </Button>
        {role.operators === 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            aria-label={`Remove ${role.name}`}
            onClick={() => {
              setAction({ kind: "delete", role });
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
    );
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Roles</h1>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          What each role opens in the console. The built-in role holds
          everything and cannot be changed, so there is always someone who can
          manage the rest.
        </p>
        <Button
          onClick={() => {
            setAction({ kind: "edit", role: null });
          }}
        >
          Add a role
        </Button>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <TableSkeleton
            columns={["Permission", "Role one", "Role two", "Role three"]}
            rows={10}
            end="button"
          />
        }
      />
      {roles.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {roles.map((role) => (
              <li key={role.id} className="list-line grid gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-0.5">
                    <h2 className="type-section-title [overflow-wrap:anywhere]">
                      {role.name}
                    </h2>
                    <p className="type-help">{people(role)}</p>
                  </div>
                  {actions(role)}
                </div>
                {role.system ? (
                  <p className="type-body">Holds every permission.</p>
                ) : role.permissions.length === 0 ? (
                  <p className="type-help">Opens nothing yet.</p>
                ) : (
                  PERMISSION_GROUPS.map((group) => {
                    const held = group.permissions.filter(([permission]) =>
                      holds(role, permission),
                    );
                    return held.length === 0 ? null : (
                      <div key={group.title} className="grid gap-1.5">
                        <h3 className="type-help">{group.title}</h3>
                        <ul className="type-body grid gap-1.5">
                          {held.map(([permission, words]) => (
                            <li key={permission} className="flex gap-2">
                              <Check
                                aria-hidden
                                className="mt-0.5 size-4 flex-none text-success"
                              />
                              {words}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })
                )}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 z-10 min-w-72 bg-card py-4 align-bottom">
                  Permission
                </TableHead>
                {roles.map((role) => (
                  <TableHead
                    key={role.id}
                    className="min-w-36 px-2 py-4 text-center align-top tracking-normal whitespace-normal normal-case"
                  >
                    <div className="grid h-full content-start justify-items-center gap-1">
                      <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                        {role.name}
                      </span>
                      <span className="type-help font-normal">
                        {people(role)}
                      </span>
                      <div className="mt-1.5 flex min-h-8 items-center">
                        {actions(role)}
                      </div>
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            {PERMISSION_GROUPS.map((group) => (
              <TableBody key={group.title}>
                <TableRow className="h-auto border-0 bg-muted hover:bg-muted">
                  <th
                    scope="rowgroup"
                    colSpan={roles.length + 1}
                    className="p-0 text-left"
                  >
                    <span className="type-help sticky left-0 inline-block px-4 py-2 font-semibold">
                      {group.title}
                    </span>
                  </th>
                </TableRow>
                {group.permissions.map(([permission, words]) => (
                  <TableRow key={permission} className="group/line">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-card px-4 py-2.5 text-left font-normal transition-colors group-hover/line:bg-surface-raised"
                    >
                      {words}
                    </th>
                    {roles.map((role) => (
                      <TableCell
                        key={role.id}
                        className="py-2.5 text-center align-middle"
                      >
                        <Holds yes={holds(role, permission)} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            ))}
          </Table>
        </>
      ) : null}
      {action?.kind === "edit" ? (
        <RoleDialog role={action.role} onClose={close} />
      ) : null}
      {action?.kind === "delete" ? (
        <Confirm
          title={`Remove the role ${action.role.name}?`}
          confirmLabel="Remove role"
          destructive
          onClose={close}
          onConfirm={() =>
            remove(action.role.id).then((result) => result.error)
          }
        >
          Nobody holds it. It can be made again later.
        </Confirm>
      ) : null}
    </section>
  );
}
