"use client";

import { OPERATOR_PERMISSIONS, type OperatorPermission } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton } from "@/components/skeletons";
import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
} from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  INVITED: "Has not set a password",
};

/** What each permission lets an operator do, in the words of the matrix (UI-SPEC item 56). */
const PERMISSION_WORDS: Record<OperatorPermission, string> = {
  "audit.read": "Read the audit trail across businesses",
  "legal.publish": "Publish the terms and the privacy notice",
  "merchant.read": "Open a business's record",
  "merchant.suspend": "Suspend and reinstate a business",
  "operator.manage": "Manage operators and roles",
  "payment.reconcile": "Run reconciliation and read its findings",
  "payment.resolve": "Resolve payment exceptions",
  "plan.manage": "Change plans and prices",
  "refund.initiate": "Start a provider refund",
  "sender.review": "Approve or refuse a business's SMS sender name",
  "settings.manage": "Change platform settings",
  "verification.review":
    "Work the verification queue and confirm owner changes",
  "wallet.review": "Review payout wallet changes",
};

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

type OperatorAction =
  { kind: "create" } | { kind: "role" | "toggle"; operator: OperatorRow };

/** UI-SPEC 4.1 item 55: who works the console. Nobody changes themselves. */
export function Operators({ me }: { me: string }) {
  const [after, setAfter] = useState<string>();
  const operators = useOperatorsQuery(after ? { after } : {});
  const roles = useRolesQuery();
  const [change] = useChangeOperatorMutation();
  const [action, setAction] = useState<OperatorAction | null>(null);
  const close = () => {
    setAction(null);
  };
  const failed = (result: { error?: CallError }) => result.error;

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="sr-only">Operators</h1>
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
        skeleton={<ListSkeleton rows={4} end="badge" />}
      />
      <ul className="grid gap-3">
        {(operators.data?.operators ?? []).map((operator) => (
          <li
            key={operator.id}
            className="list-line flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <div className="grid min-w-0 gap-1">
              <p className="type-body font-semibold [overflow-wrap:anywhere]">
                {operator.name}
                {operator.id === me ? " (you)" : ""}
              </p>
              <p className="type-help [overflow-wrap:anywhere]">
                {operator.email}
              </p>
              <div className="flex flex-wrap gap-1">
                <Badge variant="outline">{operator.roleName}</Badge>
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
                {operator.twoFactor ? (
                  <Badge variant="outline">Authenticator on</Badge>
                ) : null}
              </div>
            </div>
            {operator.id === me ? null : (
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
                  {operator.status === "DEACTIVATED"
                    ? "Reactivate"
                    : "Deactivate"}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Pager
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
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{role ? "Change role" : "Add a role"}</DialogTitle>
            <DialogDescription>
              A role opens only what is ticked. Operators holding it get the
              change at their next request.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Kwame Mensah"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="type-field-label mb-2">Can</legend>
            {OPERATOR_PERMISSIONS.map((permission) => (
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
                <Label htmlFor={`${id}-${permission}`} className="min-w-0">
                  {PERMISSION_WORDS[permission]}
                </Label>
              </div>
            ))}
          </fieldset>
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

/** UI-SPEC 4.1 item 56: each role and what it opens. */
export function Roles() {
  const roles = useRolesQuery();
  const [remove] = useDeleteRoleMutation();
  const [action, setAction] = useState<null | RoleAction>(null);
  const close = () => {
    setAction(null);
  };
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="sr-only">Roles</h1>
        <Button
          onClick={() => {
            setAction({ kind: "edit", role: null });
          }}
        >
          Add a role
        </Button>
      </div>
      <ListState
        error={roles.error}
        loading={roles.isLoading}
        onRetry={() => void roles.refetch()}
        skeleton={<ListSkeleton rows={4} lines={3} end="button" />}
      />
      <ul className="grid gap-4">
        {(roles.data ?? []).map((role) => (
          <li key={role.id} className="list-line grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="type-section-title [overflow-wrap:anywhere]">
                  {role.name}
                </h2>
                <Badge variant="outline">
                  {role.operators}{" "}
                  {role.operators === 1 ? "operator" : "operators"}
                </Badge>
              </div>
              {role.system ? null : (
                <div className="flex flex-wrap gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAction({ kind: "edit", role });
                    }}
                  >
                    Change
                  </Button>
                  {role.operators === 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => {
                        setAction({ kind: "delete", role });
                      }}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
            {role.system ? (
              <Alert>
                <AlertTitle>Built in</AlertTitle>
                <AlertDescription>
                  Holds every permission, including new ones, and cannot be
                  changed: the console can never be left with nobody able to
                  manage it.
                </AlertDescription>
              </Alert>
            ) : role.permissions.length === 0 ? (
              <p className="type-help">Opens nothing yet.</p>
            ) : (
              <ul className="type-body grid list-disc gap-1 pl-5">
                {role.permissions.map((permission) => (
                  <li key={permission}>{PERMISSION_WORDS[permission]}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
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
