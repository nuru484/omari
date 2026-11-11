"use client";

import {
  type BranchView,
  type MembershipView,
  can,
  zDigitalAddress,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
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
  useBranchesQuery,
  useCloseBranchMutation,
  useSaveBranchMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  Confirm,
  errorCode,
  ListState,
} from "./shared";

function BranchDialog({
  branch,
  businessId,
  onClose,
}: {
  branch: BranchView | null;
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [save, state] = useSaveBranchMutation();
  const [name, setName] = useState(branch?.name ?? "");
  const [location, setLocation] = useState(branch?.location ?? "");
  const [address, setAddress] = useState(branch?.digitalAddress ?? "");
  const [problems, setProblems] = useState<{
    address?: string;
    location?: string;
    name?: string;
  }>({});

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = address.trim();
    const parsed = typed === "" ? null : zDigitalAddress.safeParse(typed);
    const found = {
      ...(name.trim().length < 2 ? { name: "Give the branch a name." } : {}),
      ...(location.trim().length < 2 ? { location: "Say where it is." } : {}),
      ...(parsed && !parsed.success
        ? { address: "A digital address looks like GA-183-8164." }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    void save({
      businessId,
      input: {
        digitalAddress: parsed?.success ? parsed.data : null,
        location: location.trim(),
        name: name.trim(),
      },
      ...(branch ? { branchId: branch.id } : {}),
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  const field = (
    key: "address" | "location" | "name",
    label: string,
    value: string,
    set: (text: string) => void,
    extra: { help?: string; max: number; placeholder?: string },
  ) => (
    <Field {...(problems[key] ? { "data-invalid": true } : {})}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        value={value}
        maxLength={extra.max}
        placeholder={extra.placeholder}
        autoComplete="off"
        aria-invalid={problems[key] ? true : undefined}
        onChange={(event) => {
          set(event.target.value);
        }}
      />
      {problems[key] ? (
        <FieldError>{problems[key]}</FieldError>
      ) : extra.help ? (
        <FieldDescription>{extra.help}</FieldDescription>
      ) : null}
    </Field>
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
            <DialogTitle>
              {branch ? "Change branch" : "Add a branch"}
            </DialogTitle>
          </DialogHeader>
          <ChangeError error={state.error} />
          {field("name", "Branch name", name, setName, { max: 120 })}
          {field("location", "Where is it?", location, setLocation, {
            help: "The market, street or landmark, and the town.",
            max: 200,
          })}
          {field(
            "address",
            "GhanaPost digital address (if it has one)",
            address,
            setAddress,
            { max: 12, placeholder: "GA-183-8164" },
          )}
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

type Action =
  | { branch: BranchView | null; kind: "edit" }
  | { branch: BranchView; kind: "close" };

/** UI-SPEC 4.1 item 41: where the business sells from. Only the Owner changes it. */
export function BranchRegister({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const branches = useBranchesQuery(businessId);
  const [closeBranch] = useCloseBranchMutation();
  const [action, setAction] = useState<Action | null>(null);
  const manages = can(me.role, "branch.manage");
  const close = () => {
    setAction(null);
  };

  const takesQr = can(me.role, "sale.collect_digital");
  const actions = (branch: BranchView) =>
    branch.status !== "OPEN" ? null : (
      <div className="flex flex-wrap gap-1">
        {takesQr ? (
          <ButtonLink
            variant="ghost"
            size="sm"
            href={`/app/b/${businessId}/branches/${branch.id}/qr`}
          >
            Shop QR
          </ButtonLink>
        ) : null}
        {manages ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAction({ branch, kind: "edit" });
              }}
            >
              Change
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => {
                setAction({ branch, kind: "close" });
              }}
            >
              Close
            </Button>
          </>
        ) : null}
      </div>
    );
  const status = (branch: BranchView) =>
    branch.status === "CLOSED" ? (
      <Badge variant="secondary">Closed</Badge>
    ) : (
      <Badge variant="success">Open</Badge>
    );

  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="type-page-title">Branches</h1>
          {manages ? (
            <Button
              onClick={() => {
                setAction({ branch: null, kind: "edit" });
              }}
            >
              Add a branch
            </Button>
          ) : null}
        </div>
        <p className="type-help max-w-prose">
          The places you sell from. Each has its own stock and its own phones.
        </p>
      </div>
      <ListState
        error={branches.error}
        loading={branches.isLoading}
        onRetry={() => void branches.refetch()}
      />
      {branches.data ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {branches.data.map((branch) => (
              <li key={branch.id} className="grid gap-2 border-b pb-3">
                <p className="type-body font-semibold [overflow-wrap:anywhere]">
                  {branch.name}
                </p>
                <p className="type-help [overflow-wrap:anywhere]">
                  {[branch.location, branch.digitalAddress]
                    .filter(Boolean)
                    .join(". ")}
                </p>
                <div>{status(branch)}</div>
                {actions(branch)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Digital address</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.data.map((branch) => (
                <TableRow key={branch.id}>
                  <TableCell className="max-w-[40%]">
                    <span
                      title={branch.name}
                      className="line-clamp-2 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branch.name}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span
                      title={branch.location ?? ""}
                      className="line-clamp-2 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {branch.location}
                    </span>
                  </TableCell>
                  <TableCell className="type-identifier whitespace-nowrap">
                    {branch.digitalAddress}
                  </TableCell>
                  <TableCell>{status(branch)}</TableCell>
                  <TableCell>{actions(branch)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}

      {action?.kind === "edit" ? (
        <BranchDialog
          branch={action.branch}
          businessId={businessId}
          onClose={close}
        />
      ) : null}
      {action?.kind === "close" ? (
        <Confirm
          title={`Close ${action.branch.name}?`}
          confirmLabel="Close branch"
          destructive
          onClose={close}
          onConfirm={async (): Promise<CallError> => {
            const result = await closeBranch({
              branchId: action.branch.id,
              businessId,
            });
            // The catalogue's sentence already says what stands in the way.
            return errorCode(result.error) ? result.error : undefined;
          }}
        >
          A closed branch cannot sell or hold stock, and stays closed. It must
          hold no stock and have no phones, and another branch must stay open.
        </Confirm>
      ) : null}
    </section>
  );
}
