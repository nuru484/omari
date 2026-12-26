"use client";

import type { BranchView, DeviceView, MembershipView } from "@omari/core";

import { type SubmitEvent, useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useApproveDeviceMutation,
  useBranchesQuery,
  useDevicesQuery,
  useRenameDeviceMutation,
  useRevokeDeviceMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  Confirm,
  DEVICE_WORDS,
  ListState,
} from "./shared";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "9 Nov 2026, 14:05", in the reader's own time. */
function seen(iso: null | string): string {
  if (!iso) return "Not yet";
  const at = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(at.getDate())} ${MONTHS[at.getMonth()] ?? ""} ${String(at.getFullYear())}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

const titleOf = (device: DeviceView) => device.name ?? `Phone ${device.code}`;

function RenameDialog({
  businessId,
  device,
  onClose,
}: {
  businessId: string;
  device: DeviceView;
  onClose: () => void;
}) {
  const id = useId();
  const [rename, state] = useRenameDeviceMutation();
  const [name, setName] = useState(device.name ?? "");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setProblem("Give the phone a name.");
      return;
    }
    void rename({ businessId, deviceId: device.id, name: name.trim() }).then(
      (result) => {
        if (!result.error) onClose();
      },
    );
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
            <DialogTitle>Rename phone {device.code}</DialogTitle>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Front counter tablet"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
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

interface Action {
  device: DeviceView;
  kind: "approve" | "rename" | "revoke";
}

/**
 * UI-SPEC 4.1 item 42: the business's phones, those waiting for approval
 * first. A lost phone is removed from here (design 7.3).
 */
export function DeviceRegister({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const devices = useDevicesQuery(businessId);
  const branches = useBranchesQuery(businessId);
  const [approve] = useApproveDeviceMutation();
  const [revoke] = useRevokeDeviceMutation();
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const failed = (result: { error?: CallError }) => result.error;
  const branchName = (id: string) =>
    (branches.data ?? []).find((branch: BranchView) => branch.id === id)
      ?.name ?? "";
  // Waiting phones first: they are what someone is standing by for.
  const ordered = [...(devices.data ?? [])].sort(
    (a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"),
  );

  const status = (device: DeviceView) => (
    <Badge
      variant={
        device.status === "ACTIVE"
          ? "success"
          : device.status === "PENDING"
            ? "warning"
            : "secondary"
      }
    >
      {DEVICE_WORDS[device.status]}
    </Badge>
  );
  // No column for actions when every phone here has been removed.
  const acts = ordered.some((device) => device.status !== "REVOKED");
  const actions = (device: DeviceView) =>
    device.status === "REVOKED" ? null : (
      <div className="flex flex-wrap gap-1">
        {device.status === "PENDING" ? (
          <Button
            size="sm"
            onClick={() => {
              setAction({ device, kind: "approve" });
            }}
          >
            Approve
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAction({ device, kind: "rename" });
          }}
        >
          Rename
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => {
            setAction({ device, kind: "revoke" });
          }}
        >
          Remove
        </Button>
      </div>
    );

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Phones</h1>
      <p className="type-help max-w-[60ch]">
        A phone is set up from the phone itself, in the Omari app. Remove one
        here if it is lost or stolen: it stops working the next time it reaches
        Omari.
      </p>
      <ListState
        error={devices.error}
        loading={devices.isLoading}
        onRetry={() => void devices.refetch()}
        empty={
          devices.data?.length === 0
            ? "No phone is set up for this business yet."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={[
              "Phone",
              "Code",
              "Branch",
              "Status",
              "Last seen",
              "Actions",
            ]}
            end="badge"
            rows={4}
          />
        }
      />
      {ordered.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {ordered.map((device) => (
              <li key={device.id} className="list-line grid gap-2">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {titleOf(device)}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  Code <span className="type-identifier">{device.code}</span>.{" "}
                  {branchName(device.branchId)}
                </p>
                <div>{status(device)}</div>
                <p className="type-help">
                  Last seen: {seen(device.lastSeenAt)}
                </p>
                {actions(device)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Phone</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last seen</TableHead>
                {acts ? <TableHead>Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordered.map((device) => (
                <TableRow key={device.id}>
                  <TableCell className="max-w-[40%]">
                    <span
                      title={titleOf(device)}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {titleOf(device)}
                    </span>
                  </TableCell>
                  <TableCell className="type-identifier">
                    {device.code}
                  </TableCell>
                  <TableCell>
                    <span
                      title={branchName(device.branchId)}
                      className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branchName(device.branchId)}
                    </span>
                  </TableCell>
                  <TableCell>{status(device)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {seen(device.lastSeenAt)}
                  </TableCell>
                  {acts ? (
                    <TableCell>
                      <div className="-ml-2.5">{actions(device)}</div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}

      {action?.kind === "rename" ? (
        <RenameDialog
          businessId={businessId}
          device={action.device}
          onClose={close}
        />
      ) : null}
      {action?.kind === "approve" ? (
        <Confirm
          title={`Approve ${titleOf(action.device)}?`}
          confirmLabel="Approve"
          onClose={close}
          onConfirm={() =>
            approve({ businessId, deviceId: action.device.id }).then(failed)
          }
        >
          It can then sell for {branchName(action.device.branchId)}, under the
          code {action.device.code}. Approve only a phone you know.
        </Confirm>
      ) : null}
      {action?.kind === "revoke" ? (
        <Confirm
          title={`Remove ${titleOf(action.device)}?`}
          confirmLabel="Remove phone"
          destructive
          onClose={close}
          onConfirm={() =>
            revoke({ businessId, deviceId: action.device.id }).then(failed)
          }
        >
          It stops working the next time it reaches Omari. The sales it made
          stay in your records.
        </Confirm>
      ) : null}
    </section>
  );
}
