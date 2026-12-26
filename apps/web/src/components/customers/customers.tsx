"use client";

import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  type CustomerRow,
  localPhone,
  type MembershipView,
  newId,
  zCustomerEdit,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import {
  ChangeError,
  errorCode,
  ListState,
  Pager,
  StepUp,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Button, ButtonLink } from "@/components/ui/button";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useAddCustomerMutation,
  useCustomersQuery,
  useExportCustomersMutation,
} from "@/redux/customers-api";

/** What a customer owes, in words: nothing, an amount, or what the shop owes them. */
export const owesWords = (balance: string): string =>
  balance === "0"
    ? "Owes nothing"
    : balance.startsWith("-")
      ? `The shop owes them ${money(balance.slice(1))}`
      : `Owes ${money(balance)}`;

/** A name and a number, checked the way the server checks them. */
export function CustomerFields({
  id,
  name,
  onName,
  onPhone,
  phone,
  problems,
}: {
  id: string;
  name: string;
  onName: (name: string) => void;
  onPhone: (phone: string) => void;
  phone: string;
  problems: { name?: string; phone?: string };
}) {
  return (
    <>
      <Field {...(problems.name ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
        <Input
          placeholder="Ama Owusu"
          id={`${id}-name`}
          value={name}
          maxLength={120}
          autoComplete="off"
          aria-invalid={problems.name ? true : undefined}
          onChange={(event) => {
            onName(event.target.value);
          }}
        />
        {problems.name ? <FieldError>{problems.name}</FieldError> : null}
      </Field>
      <Field {...(problems.phone ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-phone`}>Phone number</FieldLabel>
        <Input
          id={`${id}-phone`}
          value={phone}
          type="tel"
          inputMode="tel"
          maxLength={20}
          autoComplete="off"
          placeholder="024 123 4567"
          aria-invalid={problems.phone ? true : undefined}
          onChange={(event) => {
            onPhone(event.target.value);
          }}
        />
        {problems.phone ? <FieldError>{problems.phone}</FieldError> : null}
      </Field>
    </>
  );
}

/** What is wrong with a name and a number as typed; empty when they read. */
export function customerProblems(
  name: string,
  phone: string,
): { name?: string; phone?: string } {
  const read = zCustomerEdit.safeParse({ name, phone });
  if (read.success) return {};
  const wrong = (field: string) =>
    read.error.issues.some((issue) => issue.path[0] === field);
  return {
    ...(wrong("name") ? { name: "Enter the customer's name." } : {}),
    ...(wrong("phone")
      ? { phone: "Enter a Ghanaian phone number, such as 024 123 4567." }
      : {}),
  };
}

function AddCustomer({
  businessId,
  onClose,
}: {
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  // One id for this dialog: saved twice, it is one customer.
  const [customerId] = useState(newId);
  const [add, state] = useAddCustomerMutation();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [checked, setChecked] = useState(false);
  const problems = checked ? customerProblems(name, phone) : {};
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    const read = zCustomerEdit.safeParse({ name, phone });
    if (!read.success) return;
    void add({ businessId, id: customerId, ...read.data }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Add a customer</DialogTitle>
            <DialogDescription>
              A customer is known by their phone number. If you already have
              someone with this number, they stay as they are.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <CustomerFields
            id={id}
            name={name}
            phone={phone}
            onName={setName}
            onPhone={setPhone}
            problems={problems}
          />
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Adding" : "Add the customer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * UI-SPEC 4.7 item 209: take the whole customer list out as a sheet. It
 * asks first, then for a fresh code, and the audit trail keeps that it
 * was taken.
 */
function ExportCustomers({
  businessId,
  onClose,
}: {
  businessId: string;
  onClose: () => void;
}) {
  const [run, state] = useExportCustomersMutation();
  const [needsCode, setNeedsCode] = useState(false);
  const take = () => {
    void run(businessId).then((result) => {
      if (errorCode(result.error) === "STEP_UP_REQUIRED") {
        setNeedsCode(true);
        return;
      }
      if (result.data === undefined) return;
      const url = URL.createObjectURL(
        new Blob([result.data], { type: "text/csv" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "omari-customers.csv";
      link.click();
      URL.revokeObjectURL(url);
      onClose();
    });
  };
  if (needsCode)
    return (
      <StepUp
        onClose={onClose}
        onConfirmed={() => {
          setNeedsCode(false);
          take();
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Take your customer list out of Omari?</DialogTitle>
          <DialogDescription>
            You will get a file with every customer&apos;s name, phone number
            and what they owe. Once it leaves Omari, keeping it safe is yours:
            your customers gave their numbers to your shop, not to anyone else.
            Omari keeps a record that you took it.
          </DialogDescription>
        </DialogHeader>
        {errorCode(state.error) === "STEP_UP_REQUIRED" ? null : (
          <ChangeError error={state.error} />
        )}
        <DialogFooter>
          <DialogClose
            render={<Button variant="outline" />}
            disabled={state.isLoading}
          >
            Cancel
          </DialogClose>
          <Button disabled={state.isLoading} onClick={take}>
            {state.isLoading ? "Preparing the file" : "Download the list"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * UI-SPEC 4.7 item 206: the business's customers by name, found by part of
 * a name or a number, with what each owes. They belong to this business
 * alone.
 */
export function Customers({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const id = useId();
  const base = `/app/b/${businessId}/customers`;
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<"all" | "messages" | "owing">("all");
  const owing = show === "owing";
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const [doing, setDoing] = useState<"add" | "export" | null>(null);
  const found = useCustomersQuery({
    businessId,
    ...(search ? { search } : {}),
    ...(owing ? { owing: "1" as const } : {}),
    ...(show === "messages" ? { messages: "1" as const } : {}),
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.customers ?? [];
  const adds = can(me.role, "customer.create") && me.status === "APPROVED";
  const owner = can(me.role, "customer.export");
  const name = (row: CustomerRow) => (
    <Link
      href={`${base}/${row.id}`}
      className="font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
    >
      {row.name}
    </Link>
  );
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="sr-only">Customers</h1>
          <div className="flex flex-wrap gap-2">
            {owner ? (
              <>
                <ButtonLink variant="outline" href={`${base}/import`}>
                  Import
                </ButtonLink>
                <Button
                  variant="outline"
                  onClick={() => {
                    setDoing("export");
                  }}
                >
                  Export
                </Button>
              </>
            ) : null}
            {adds ? (
              <Button
                onClick={() => {
                  setDoing("add");
                }}
              >
                Add a customer
              </Button>
            ) : null}
          </div>
        </div>
        <p className="type-help max-w-prose">
          The people who buy from you, what they owe, and whether they agreed to
          messages.
        </p>
      </div>
      <form
        className="list-filters grid gap-3"
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          setAfter(undefined);
          setSearch(typed.trim());
        }}
      >
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-search`}>Name or phone number</FieldLabel>
          <Input
            placeholder="Name or phone number"
            id={`${id}-search`}
            type="search"
            value={typed}
            maxLength={60}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Show"
      >
        {(
          [
            ["all", "Everyone"],
            ["owing", "Who owes"],
            ["messages", "Agreed to messages"],
          ] as const
        ).map(([option, label]) => (
          <Button
            key={option}
            size="sm"
            variant={show === option ? "default" : "outline"}
            aria-pressed={show === option}
            onClick={() => {
              setAfter(undefined);
              setShow(option);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? search
              ? "No customer matches. Try part of the name, or the number."
              : owing
                ? "Nobody owes anything."
                : show === "messages"
                  ? "Nobody has agreed to messages yet. A customer agrees on the payment page, or tells your staff."
                  : after
                    ? "No more customers."
                    : "No customers yet. Add one here, or at the counter when you sell."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={["Name", "Phone number", "Owes"]}
            right={["Owes"]}
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-0.5">
                <p className="type-body">{name(row)}</p>
                <p className="type-help">{localPhone(row.phone)}</p>
                <p
                  className={
                    row.balance === "0"
                      ? "type-help"
                      : "type-body font-semibold"
                  }
                >
                  {owesWords(row.balance)}
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/5">Name</TableHead>
                <TableHead>Phone number</TableHead>
                <TableHead className="text-right">Owes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={row.name}
                      className="line-clamp-1 min-w-0 whitespace-normal"
                    >
                      {name(row)}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {localPhone(row.phone)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {row.balance === "0"
                      ? ""
                      : row.balance.startsWith("-")
                        ? `Shop owes ${money(row.balance.slice(1))}`
                        : money(row.balance)}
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
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "From the start", more: "More customers" }}
      />
      {doing === "add" ? (
        <AddCustomer
          businessId={businessId}
          onClose={() => {
            setDoing(null);
          }}
        />
      ) : null}
      {doing === "export" ? (
        <ExportCustomers
          businessId={businessId}
          onClose={() => {
            setDoing(null);
          }}
        />
      ) : null}
    </section>
  );
}
