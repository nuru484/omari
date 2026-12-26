"use client";

import {
  can,
  type BranchView,
  canManageRole,
  type InvitationView,
  localPhone,
  type MemberRole,
  type MembershipView,
  type StaffView,
  zPhone,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import { Face } from "@/components/face";
import { PictureField } from "@/components/picture-field";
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
  type StaffInput,
  useBranchesQuery,
  useCancelInvitationMutation,
  useInvitationsQuery,
  useInviteStaffMutation,
  useRemovePhotoMutation,
  useResetPinMutation,
  useSetPhotoMutation,
  useSetStandingMutation,
  useStaffQuery,
  useUpdateStaffMutation,
} from "@/redux/business-api";

import { MemberAccess } from "./roles";
import {
  type CallError,
  ChangeError,
  Confirm,
  errorCode,
  ListState,
  ROLE_MEANS,
  roleWord,
  StepUp,
} from "./shared";

const ROLES: Exclude<MemberRole, "OWNER">[] = [
  "CASHIER",
  "STOCK_KEEPER",
  "MANAGER",
];

const nameOf = (member: StaffView) => member.name ?? localPhone(member.phone);

function branchesLine(
  member: { allBranches: boolean; branchIds: string[]; role?: MemberRole },
  branches: readonly BranchView[],
): string {
  if (member.allBranches || member.role === "OWNER") return "All branches";
  const names = member.branchIds.map(
    (id) => branches.find((branch) => branch.id === id)?.name ?? "A branch",
  );
  return names.join(", ");
}

/** Name, role and branches, for inviting someone or changing them. */
function StaffForm({
  branches,
  onChange,
  roles,
  value,
}: {
  branches: readonly BranchView[];
  onChange: (value: StaffInput) => void;
  roles: readonly Exclude<MemberRole, "OWNER">[];
  value: StaffInput;
}) {
  const id = useId();
  const open = branches.filter((branch) => branch.status === "OPEN");
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input
          placeholder="Abena Boateng"
          id={`${id}-name`}
          value={value.name}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => {
            onChange({ ...value, name: event.target.value });
          }}
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="type-field-label mb-2">Role</legend>
        <RadioGroup
          value={value.role}
          onValueChange={(role) => {
            onChange({ ...value, role: role as StaffInput["role"] });
          }}
        >
          {roles.map((role) => (
            <div key={role} className="flex items-start gap-2">
              <RadioGroupItem
                id={`${id}-${role}`}
                value={role}
                className="mt-1"
              />
              <Label htmlFor={`${id}-${role}`} className="grid gap-0.5">
                <span>{roleWord(role)}</span>
                <span className="type-help font-normal">
                  {ROLE_MEANS[role]}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      {open.length > 1 ? (
        <fieldset className="grid gap-2">
          <legend className="type-field-label mb-2">Branches</legend>
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-all`}
              checked={value.allBranches}
              onCheckedChange={(allBranches) => {
                onChange({ ...value, allBranches });
              }}
            />
            <Label htmlFor={`${id}-all`}>Works in every branch</Label>
          </div>
          {value.allBranches
            ? null
            : open.map((branch) => (
                <div key={branch.id} className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${branch.id}`}
                    checked={value.branchIds.includes(branch.id)}
                    onCheckedChange={(on) => {
                      onChange({
                        ...value,
                        branchIds: on
                          ? [...value.branchIds, branch.id]
                          : value.branchIds.filter((b) => b !== branch.id),
                      });
                    }}
                  />
                  <Label
                    htmlFor={`${id}-${branch.id}`}
                    className="min-w-0 [overflow-wrap:anywhere]"
                  >
                    {branch.name}
                  </Label>
                </div>
              ))}
        </fieldset>
      ) : null}
    </>
  );
}

const staffProblem = (value: StaffInput): string | undefined =>
  value.name.trim().length < 2
    ? "Enter their name."
    : !value.allBranches && value.branchIds.length === 0
      ? "Choose at least one branch."
      : undefined;

function InviteDialog({
  branches,
  businessId,
  onClose,
  roles,
}: {
  branches: readonly BranchView[];
  businessId: string;
  onClose: () => void;
  roles: readonly Exclude<MemberRole, "OWNER">[];
}) {
  const id = useId();
  const [invite, state] = useInviteStaffMutation();
  const [phone, setPhone] = useState("");
  const [person, setPerson] = useState<StaffInput>({
    allBranches: true,
    branchIds: [],
    name: "",
    role: "CASHIER",
  });
  const [problem, setProblem] = useState<{ form?: string; phone?: string }>({});

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invalid = staffProblem(person);
    const found = {
      ...(zPhone.safeParse(phone).success
        ? {}
        : { phone: "Enter a Ghana phone number, like 024 123 4567." }),
      ...(invalid === undefined ? {} : { form: invalid }),
    };
    setProblem(found);
    if (Object.keys(found).length > 0) return;
    void invite({
      businessId,
      input: { ...person, name: person.name.trim(), phone },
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
            <DialogTitle>Invite someone</DialogTitle>
            <DialogDescription>
              We text them an invitation. They get the Omari app, sign up with
              this number, and accept.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem.phone ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-phone`}>Their phone number</FieldLabel>
            <Input
              id={`${id}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="024 123 4567"
              value={phone}
              aria-invalid={problem.phone ? true : undefined}
              onChange={(event) => {
                setPhone(event.target.value);
              }}
            />
            {problem.phone ? <FieldError>{problem.phone}</FieldError> : null}
          </Field>
          <StaffForm
            branches={branches}
            roles={roles}
            value={person}
            onChange={setPerson}
          />
          {problem.form ? <FieldError>{problem.form}</FieldError> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Sending" : "Send invitation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  branches,
  businessId,
  member,
  onClose,
  roles,
}: {
  branches: readonly BranchView[];
  businessId: string;
  member: StaffView;
  onClose: () => void;
  roles: readonly Exclude<MemberRole, "OWNER">[];
}) {
  const [update, state] = useUpdateStaffMutation();
  const [setPhoto] = useSetPhotoMutation();
  const [removePhoto] = useRemovePhotoMutation();
  // Kept here too: the member handed in is as they were when this opened.
  const [photoUrl, setPhotoUrl] = useState(member.photoUrl);
  const [form, setForm] = useState<StaffInput>({
    allBranches: member.allBranches,
    branchIds: member.branchIds,
    name: member.name ?? "",
    role: member.role === "OWNER" ? "MANAGER" : member.role,
  });
  const [problem, setProblem] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);

  const save = () => {
    void update({
      businessId,
      input: { ...form, name: form.name.trim() },
      membershipId: member.id,
    }).then((result) => {
      // Making someone a Manager asks for a fresh code first.
      if (errorCode(result.error) === "STEP_UP_REQUIRED") setNeedsCode(true);
      else if (!result.error) onClose();
    });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invalid = staffProblem(form);
    setProblem(invalid);
    if (!invalid) save();
  };

  if (needsCode)
    return (
      <StepUp
        onClose={onClose}
        onConfirmed={() => {
          setNeedsCode(false);
          save();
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
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Change {nameOf(member)}
            </DialogTitle>
            <DialogDescription>{localPhone(member.phone)}</DialogDescription>
          </DialogHeader>
          {errorCode(state.error) === "STEP_UP_REQUIRED" ? null : (
            <ChangeError error={state.error} />
          )}
          <PictureField
            round
            noun="photo"
            has={photoUrl !== null}
            src={photoUrl ? `/api/v1${photoUrl}` : null}
            help="How the shop knows who is who. Only you and the owner can change it."
            removeAsk="Their initials show in its place."
            onSend={async (file) => {
              const sent = await setPhoto({
                businessId,
                file,
                membershipId: member.id,
              });
              if (sent.data) setPhotoUrl(sent.data.photoUrl);
              return sent.error;
            }}
            onRemove={async () => {
              const gone = await removePhoto({
                businessId,
                membershipId: member.id,
              });
              if (!gone.error) setPhotoUrl(null);
              return gone.error;
            }}
          >
            <Face
              name={nameOf(member)}
              photoUrl={photoUrl}
              className="size-20 text-2xl"
            />
          </PictureField>
          <StaffForm
            branches={branches}
            roles={roles}
            value={form}
            onChange={setForm}
          />
          {problem ? <FieldError>{problem}</FieldError> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Action =
  | {
      kind: "access" | "edit" | "remove" | "reset" | "suspend";
      member: StaffView;
    }
  | { kind: "invite" }
  | { kind: "uninvite"; offer: InvitationView };

/**
 * UI-SPEC 4.1 item 40: who works here, with what an Owner or Manager may
 * change about each. What the signed-in member may not do is absent.
 */
export function StaffRegister({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const staff = useStaffQuery(businessId);
  const invitations = useInvitationsQuery(businessId);
  const branches = useBranchesQuery(businessId);
  const [setStanding] = useSetStandingMutation();
  const [resetPin] = useResetPinMutation();
  const [cancelInvitation] = useCancelInvitationMutation();
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const roles: readonly Exclude<MemberRole, "OWNER">[] =
    me.role === "OWNER" ? ROLES : ["CASHIER", "STOCK_KEEPER"];
  const all = branches.data ?? [];
  const manageable = (member: StaffView) =>
    member.id !== me.membershipId && canManageRole(me.role, member.role);
  const failed = (result: { error?: CallError }) => result.error;

  const actions = (member: StaffView) =>
    manageable(member) ? (
      <div className="flex flex-wrap gap-x-1 gap-y-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAction({ kind: "edit", member });
          }}
        >
          Change
        </Button>
        {can(me, "access.manage") ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAction({ kind: "access", member });
            }}
          >
            Access
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAction({ kind: "reset", member });
          }}
        >
          Reset PIN
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAction({ kind: "suspend", member });
          }}
        >
          {member.status === "SUSPENDED" ? "Reinstate" : "Suspend"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => {
            setAction({ kind: "remove", member });
          }}
        >
          Remove
        </Button>
      </div>
    ) : member.id === me.membershipId ? (
      // Nobody suspends or removes themselves: their own record is elsewhere.
      <ButtonLink
        variant="ghost"
        size="sm"
        href={`/app/b/${businessId}/profile`}
      >
        Your profile
      </ButtonLink>
    ) : null;
  const standing = (member: StaffView) => (
    <div className="flex flex-wrap gap-1">
      <Badge variant="outline">{roleWord(member.role)}</Badge>
      {member.status === "SUSPENDED" ? (
        <Badge variant="warning">Suspended</Badge>
      ) : null}
      {member.ownAccess ? <Badge variant="secondary">Own access</Badge> : null}
      {member.hasPin ? null : <Badge variant="secondary">No PIN yet</Badge>}
    </div>
  );

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="sr-only">Staff</h1>
          <Button
            onClick={() => {
              setAction({ kind: "invite" });
            }}
          >
            Invite someone
          </Button>
        </div>
        <p className="type-help max-w-prose">
          The people who work here, what each may do, and the branches they work
          in.
        </p>
      </div>
      <ListState
        error={staff.error}
        loading={staff.isLoading}
        onRetry={() => void staff.refetch()}
        skeleton={
          <TableSkeleton
            columns={["Name", "Phone", "Role", "Branches", "Actions"]}
            end="badge"
            rows={5}
            thumb="round"
          />
        }
      />
      {staff.data ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {staff.data.map((member) => (
              <li key={member.id} className="list-line grid gap-2">
                <div className="flex items-center gap-3">
                  <Face name={nameOf(member)} photoUrl={member.photoUrl} />
                  <div className="grid min-w-0">
                    <p className="type-body font-semibold [overflow-wrap:anywhere]">
                      {nameOf(member)}
                    </p>
                    {member.name ? (
                      <p className="type-help">{localPhone(member.phone)}</p>
                    ) : null}
                  </div>
                </div>
                {standing(member)}
                <p className="type-help [overflow-wrap:anywhere]">
                  {branchesLine(member, all)}
                </p>
                {actions(member)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Branches</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.data.map((member) => (
                <TableRow key={member.id}>
                  <TableCell className="max-w-[40%]">
                    <div className="cell-media">
                      <Face
                        name={nameOf(member)}
                        photoUrl={member.photoUrl}
                        className="size-9 text-sm"
                      />
                      <span
                        title={nameOf(member)}
                        className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                      >
                        {nameOf(member)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {localPhone(member.phone)}
                  </TableCell>
                  <TableCell>{standing(member)}</TableCell>
                  <TableCell>
                    <span
                      title={branchesLine(member, all)}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branchesLine(member, all)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="-ml-2.5">{actions(member)}</div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}

      {invitations.data && invitations.data.length > 0 ? (
        <section className="grid gap-3">
          <h2 className="type-section-title">Invited, not joined yet</h2>
          <ul className="grid gap-3">
            {invitations.data.map((offer) => (
              <li
                key={offer.id}
                className="list-line flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="type-body font-semibold [overflow-wrap:anywhere]">
                    {offer.name}
                  </p>
                  <p className="type-help">
                    {roleWord(offer.role)}. {localPhone(offer.phone)}.{" "}
                    {branchesLine(offer, all)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setAction({ kind: "uninvite", offer });
                  }}
                >
                  Take back
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {action?.kind === "invite" ? (
        <InviteDialog
          branches={all}
          businessId={businessId}
          roles={roles}
          onClose={close}
        />
      ) : null}
      {action?.kind === "edit" ? (
        <EditDialog
          branches={all}
          businessId={businessId}
          member={action.member}
          roles={roles}
          onClose={close}
        />
      ) : null}
      {action?.kind === "access" ? (
        <MemberAccess
          businessId={businessId}
          member={action.member}
          name={nameOf(action.member)}
          onClose={close}
        />
      ) : null}
      {action?.kind === "reset" ? (
        <Confirm
          title={`Reset ${nameOf(action.member)}'s PIN?`}
          confirmLabel="Reset PIN"
          onClose={close}
          onConfirm={() =>
            resetPin({ businessId, membershipId: action.member.id }).then(
              failed,
            )
          }
        >
          They choose a new one the next time they sign in. Until then they
          cannot be switched to on a phone.
        </Confirm>
      ) : null}
      {action?.kind === "suspend" ? (
        <Confirm
          title={
            action.member.status === "SUSPENDED"
              ? `Let ${nameOf(action.member)} work again?`
              : `Suspend ${nameOf(action.member)}?`
          }
          confirmLabel={
            action.member.status === "SUSPENDED" ? "Reinstate" : "Suspend"
          }
          destructive={action.member.status !== "SUSPENDED"}
          onClose={close}
          onConfirm={() =>
            setStanding({
              businessId,
              membershipId: action.member.id,
              status:
                action.member.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED",
            }).then(failed)
          }
        >
          {action.member.status === "SUSPENDED"
            ? "They can sign in and sell again at once."
            : "They cannot sell or sign in to this business until you let them back."}
        </Confirm>
      ) : null}
      {action?.kind === "remove" ? (
        <Confirm
          title={`Remove ${nameOf(action.member)}?`}
          confirmLabel="Remove"
          destructive
          onClose={close}
          onConfirm={() =>
            setStanding({
              businessId,
              membershipId: action.member.id,
              status: "REMOVED",
            }).then(failed)
          }
        >
          They lose access for good. Their past sales stay in your records.
        </Confirm>
      ) : null}
      {action?.kind === "uninvite" ? (
        <Confirm
          title={`Take back ${action.offer.name}'s invitation?`}
          confirmLabel="Take it back"
          destructive
          onClose={close}
          onConfirm={() =>
            cancelInvitation({
              businessId,
              invitationId: action.offer.id,
            }).then(failed)
          }
        >
          They will not be able to join with it.
        </Confirm>
      ) : null}
    </section>
  );
}
