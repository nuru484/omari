"use client";

import {
  ACCESS_GROUPS,
  type AccessItem,
  can,
  holdsItem,
  type MembershipView,
  type Permission,
  type RoleView,
  type StaffRole,
  type StaffView,
  usualAccess,
  withItem,
} from "@omari/core";
import { Lock } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

import { saved } from "@/components/edit-part";
import {
  type PermissionGroup,
  PermissionTicks,
  RoleGrid,
} from "@/components/permissions";
import { TableSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  useBusinessRolesQuery,
  useSetMemberAccessMutation,
  useSetRoleAccessMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  errorCode,
  ListState,
  roleWord,
  StepUp,
} from "./shared";

// An item goes by the first of its permissions.
const keyOf = (item: AccessItem): string => item.permissions[0] ?? item.label;
const ITEMS = new Map(
  ACCESS_GROUPS.flatMap((group) => group.items).map((item) => [
    keyOf(item),
    item,
  ]),
);
const groupsFor = (role?: StaffRole): PermissionGroup[] =>
  ACCESS_GROUPS.map((group) => ({
    items: group.items
      .filter((item) => !role || !item.only || item.only === role)
      .map((item) => ({ key: keyOf(item), label: item.label })),
    title: group.title,
  }));

function Ticks({
  onChange,
  permissions,
  role,
}: {
  onChange: (permissions: Permission[]) => void;
  permissions: readonly Permission[];
  role: StaffRole;
}) {
  return (
    <PermissionTicks
      groups={groupsFor(role)}
      held={(key) => {
        const item = ITEMS.get(key);
        return item !== undefined && holdsItem({ permissions }, item);
      }}
      onChange={(keys, on) => {
        onChange(
          keys.reduce<Permission[]>(
            (now, key) => {
              const item = ITEMS.get(key);
              return item ? withItem(role, now, item, on) : now;
            },
            [...permissions],
          ),
        );
      }}
    />
  );
}

/** The frame of a change of access: a fresh code first where one is asked for. */
function AccessDialog({
  children,
  error,
  footer,
  help,
  onClose,
  onSave,
  saving,
  title,
}: {
  children: React.ReactNode;
  error: CallError;
  footer?: React.ReactNode;
  help: string;
  onClose: () => void;
  onSave: () => void;
  saving: boolean;
  title: string;
}) {
  const [passed, setPassed] = useState<CallError>();
  if (errorCode(error) === "STEP_UP_REQUIRED" && error !== passed)
    return (
      <StepUp
        onClose={onClose}
        onConfirmed={() => {
          setPassed(error);
          onSave();
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            onSave();
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {title}
            </DialogTitle>
            <DialogDescription>{help}</DialogDescription>
          </DialogHeader>
          {error === passed ? null : <ChangeError error={error} />}
          {children}
          <DialogFooter>
            {footer}
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const same = (one: readonly Permission[], other: readonly Permission[]) =>
  one.length === other.length && one.every((each) => other.includes(each));

function RoleAccess({
  businessId,
  onClose,
  role: { permissions: now, role },
}: {
  businessId: string;
  onClose: () => void;
  role: { role: StaffRole } & RoleView;
}) {
  const [save, state] = useSetRoleAccessMutation();
  const [permissions, setPermissions] = useState<Permission[]>(now);
  const usual = usualAccess(role);
  return (
    <AccessDialog
      title={`What a ${roleWord(role).toLowerCase()} may do`}
      help="It holds on the web and in the phone app, from each person's next request. Anyone you gave access of their own keeps it."
      error={state.error}
      saving={state.isLoading}
      onClose={onClose}
      onSave={() => {
        void save({
          businessId,
          // The usual is kept as the usual, so it follows Omari's own changes.
          permissions: same(permissions, usual) ? null : permissions,
          role,
        }).then((result) => {
          if (result.error) return;
          saved(`${roleWord(role)} access is saved`);
          onClose();
        });
      }}
      footer={
        same(permissions, usual) ? null : (
          <Button
            variant="ghost"
            className="sm:mr-auto"
            onClick={() => {
              setPermissions(usual);
            }}
          >
            Back to the usual
          </Button>
        )
      }
    >
      <Ticks role={role} permissions={permissions} onChange={setPermissions} />
    </AccessDialog>
  );
}

/** One person's access: their role's, or a list of their own. */
export function MemberAccess({
  businessId,
  member,
  name,
  onClose,
}: {
  businessId: string;
  member: StaffView;
  name: string;
  onClose: () => void;
}) {
  const id = useId();
  const role = member.role as StaffRole;
  const [save, state] = useSetMemberAccessMutation();
  const [own, setOwn] = useState(member.ownAccess);
  const [permissions, setPermissions] = useState<Permission[]>(
    member.permissions,
  );
  return (
    <AccessDialog
      title={`What ${name} may do`}
      help="It holds on the web and in the phone app, from their next request."
      error={state.error}
      saving={state.isLoading}
      onClose={onClose}
      onSave={() => {
        void save({
          businessId,
          membershipId: member.id,
          permissions: own ? permissions : null,
        }).then((result) => {
          if (result.error) return;
          saved(`${name}'s access is saved`);
          onClose();
        });
      }}
    >
      <RadioGroup
        aria-label="Whose access they have"
        value={own ? "own" : "role"}
        onValueChange={(next) => {
          setOwn(next === "own");
        }}
      >
        {(
          [
            [
              "role",
              `The same as every ${roleWord(role).toLowerCase()}`,
              "It changes when you change the role.",
            ],
            [
              "own",
              "Access of their own",
              "It stays as you set it here, whatever the role allows.",
            ],
          ] as const
        ).map(([value, label, help]) => (
          <div key={value} className="flex items-start gap-2">
            <RadioGroupItem
              id={`${id}-${value}`}
              value={value}
              className="mt-1"
            />
            <Label htmlFor={`${id}-${value}`} className="grid gap-0.5">
              <span>{label}</span>
              <span className="type-help font-normal">{help}</span>
            </Label>
          </div>
        ))}
      </RadioGroup>
      {own ? (
        <Ticks
          role={role}
          permissions={permissions}
          onChange={setPermissions}
        />
      ) : null}
    </AccessDialog>
  );
}

/** What each role may do in this business, for its owner to change. */
export function BusinessRoles({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const found = useBusinessRolesQuery(businessId);
  const [editing, setEditing] = useState<StaffRole>();
  const roles = found.data ?? [];
  const edited = roles.find((one) => one.role === editing);
  const changes = can(me, "access.manage") && me.standing === "OPEN";
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Roles</h1>
      <p className="type-help max-w-prose">
        What each role may do, on the web and in the phone app. To let one
        person do more or less than their role, open Staff and choose Access
        beside their name.
      </p>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <TableSkeleton
            columns={["Permission", "Owner", "Manager", "Cashier", "Stock"]}
            rows={12}
            end="button"
          />
        }
      />
      {roles.length > 0 ? (
        <RoleGrid
          groups={groupsFor()}
          roles={roles.map((one) => ({
            actions:
              one.role === "OWNER" ? (
                <span className="type-help inline-flex items-center gap-1.5">
                  <Lock aria-hidden className="size-3.5" />
                  Everything
                </span>
              ) : changes ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Edit what a ${roleWord(one.role).toLowerCase()} may do`}
                  onClick={() => {
                    setEditing(one.role as StaffRole);
                  }}
                >
                  Edit
                </Button>
              ) : null,
            ...(one.role === "OWNER"
              ? {
                  everything:
                    "May do everything, the payout wallet, the plan and access included.",
                }
              : {}),
            holds: (key) => {
              const item = ITEMS.get(key);
              return item !== undefined && holdsItem(one, item);
            },
            key: one.role,
            name: roleWord(one.role),
            note: `${String(one.members)} ${one.members === 1 ? "person" : "people"}${one.changed ? ", changed by you" : ""}`,
          }))}
        />
      ) : null}
      {edited && editing ? (
        <RoleAccess
          businessId={businessId}
          role={{ ...edited, role: editing }}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      ) : null}
    </section>
  );
}
