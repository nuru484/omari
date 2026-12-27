"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { usePageSize } from "@/hooks/use-page-size";
import {
  type ExpenseCategoryView,
  expenseDayProblem,
  type ExpenseView,
  type MembershipView,
  Money,
  newId,
} from "@omari/core";
import { FactsSkeleton, Loading, TableSkeleton } from "@/components/skeletons";
import { presets } from "@/components/reports/reports";
import { PeriodChip } from "@/components/ui/period-chip";
import { dayWord } from "@/lib/day";
import { DateField } from "@/components/ui/date-field";
import { type SubmitEvent, useId, useRef, useState } from "react";

import {
  ConfirmButton,
  ChangeError,
  ListState,
  Pager,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { SelectField } from "@/components/ui/select-field";
import {
  BranchSelect,
  todayInGhana,
  useBranch,
} from "@/components/stock/shared";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import {
  type ExpenseQuery,
  useArchiveExpenseCategoryMutation,
  useDeleteExpenseMutation,
  useEditExpenseMutation,
  useExpenseCategoriesQuery,
  useExpenseQuery,
  useExpensesQuery,
  useRecordExpenseMutation,
  useRemoveExpensePhotoMutation,
  useSaveExpenseCategoryMutation,
  useSetExpensePhotoMutation,
} from "@/redux/expenses-api";

/** A wire amount as it is typed: "250.00". */
const plain = (wire: string) =>
  money(wire).replace("GHS ", "").replaceAll(",", "");

/** Adds an expense, or changes one. */
function ExpenseForm({
  businessId,
  categories,
  expense,
  me,
  onClose,
}: {
  businessId: string;
  categories: ExpenseCategoryView[];
  expense: ExpenseView | null;
  me: MembershipView;
  onClose: () => void;
}) {
  const id = useId();
  // One id for this form: sent twice, it is one expense.
  const [expenseId] = useState(newId);
  const [record, recording] = useRecordExpenseMutation();
  const [edit, editing] = useEditExpenseMutation();
  const state = expense ? editing : recording;
  const [amount, setAmount] = useState(expense ? plain(expense.amount) : "");
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? todayInGhana());
  const [categoryId, setCategoryId] = useState(expense?.category.id ?? "");
  const [picked, setPicked] = useState(expense?.branch.id ?? "");
  const [note, setNote] = useState(expense?.note ?? "");
  const [problems, setProblems] = useState<{
    amount?: string;
    category?: string;
    spentOn?: string;
  }>({});
  const { branchId, open } = useBranch(me, picked);
  // A category that was archived stays on the expense that has it.
  const offered = categories.filter(
    (category) => !category.archived || category.id === expense?.category.id,
  );

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    let pesewas: null | string = null;
    try {
      const typed = Money.parse(amount.trim().replaceAll(",", ""));
      if (typed > 0n) pesewas = Money.toWire(typed);
    } catch {
      pesewas = null;
    }
    const day = /^\d{4}-\d{2}-\d{2}$/.test(spentOn)
      ? expenseDayProblem(spentOn, todayInGhana())
      : "Choose the day it was spent.";
    const found = {
      ...(pesewas === null
        ? { amount: "Enter what was spent, such as 50 or 120.50." }
        : {}),
      ...(categoryId ? {} : { category: "Choose what it was for." }),
      ...(day ? { spentOn: day } : {}),
    };
    setProblems(found);
    if (pesewas === null || !categoryId || day || !branchId) return;
    const fields = {
      amount: pesewas,
      branchId,
      businessId,
      categoryId,
      note: note.trim() || null,
      spentOn,
    };
    void (
      expense
        ? edit({ ...fields, id: expense.id })
        : record({ ...fields, id: expenseId })
    ).then((result) => {
      if (!result.error) onClose();
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {expense ? "Change the expense" : "Record an expense"}
            </DialogTitle>
            <DialogDescription>
              {expense
                ? "What it said before is kept in the audit trail."
                : "Money the business spent. It is your own record, as cash is."}
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field {...(problems.amount ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-amount`}>Amount, in cedis</FieldLabel>
              <Input
                placeholder="45.00"
                id={`${id}-amount`}
                value={amount}
                inputMode="decimal"
                autoComplete="off"
                maxLength={14}
                aria-invalid={problems.amount ? true : undefined}
                onChange={(event) => {
                  setAmount(event.target.value);
                }}
              />
              {problems.amount ? (
                <FieldError>{problems.amount}</FieldError>
              ) : null}
            </Field>
            <Field {...(problems.spentOn ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-day`}>Day it was spent</FieldLabel>
              <DateField
                id={`${id}-day`}
                value={spentOn}
                max={todayInGhana()}
                aria-invalid={problems.spentOn ? true : undefined}
                onChange={(next) => {
                  setSpentOn(next);
                }}
              />
              {problems.spentOn ? (
                <FieldError>{problems.spentOn}</FieldError>
              ) : null}
            </Field>
          </div>
          <Field {...(problems.category ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-category`}>What it was for</FieldLabel>
            <SelectField
              id={`${id}-category`}
              value={categoryId}
              aria-invalid={problems.category ? true : undefined}
              onChange={(next) => {
                setCategoryId(next);
              }}
            >
              <option value="">Choose a category</option>
              {offered.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
            {problems.category ? (
              <FieldError>{problems.category}</FieldError>
            ) : null}
          </Field>
          {open.length > 1 ? (
            <BranchSelect open={open} value={branchId} onChange={setPicked} />
          ) : null}
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note</FieldLabel>
            <Textarea
              placeholder="Bought cleaning supplies at Makola Market"
              id={`${id}-note`}
              value={note}
              rows={2}
              maxLength={300}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
            <FieldDescription>
              Such as who was paid, or what was bought. You can leave it empty.
            </FieldDescription>
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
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

/** Deleting says why; the expense stays on record and counts for nothing. */
function DeleteExpense({
  businessId,
  expense,
  onClose,
}: {
  businessId: string;
  expense: ExpenseView;
  onClose: () => void;
}) {
  const id = useId();
  const [remove, state] = useDeleteExpenseMutation();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setProblem("Say why, in a few words.");
      return;
    }
    setProblem(undefined);
    void remove({ businessId, id: expense.id, reason: reason.trim() }).then(
      (result) => {
        if (!result.error) onClose();
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              Delete this expense of {money(expense.amount)}?
            </DialogTitle>
            <DialogDescription>
              It stops counting in your totals and reports. It stays on record,
              with your reason, under deleted expenses.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              placeholder="Entered twice by mistake"
              id={`${id}-reason`}
              value={reason}
              rows={2}
              maxLength={300}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Keep it
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Deleting" : "Delete the expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** One expense, whole: what it says, its photo, and what may be done with it. */
function ExpenseRecord({
  businessId,
  expenseId,
  manages,
  onChange,
  onClose,
  onDelete,
}: {
  businessId: string;
  expenseId: string;
  manages: boolean;
  onChange: (expense: ExpenseView) => void;
  onClose: () => void;
  onDelete: (expense: ExpenseView) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const found = useExpenseQuery({ businessId, id: expenseId });
  const [setPhoto, setting] = useSetExpensePhotoMutation();
  const [removePhoto, removing] = useRemoveExpensePhotoMutation();
  // A new address each time the photo changes: the old picture is never shown for the new one.
  const [version, setVersion] = useState(0);
  const expense = found.data;
  const live = manages && expense?.deleted === null;
  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {expense ? `${money(expense.amount)} spent` : "Expense"}
          </DialogTitle>
          <DialogDescription>
            {expense
              ? `${expense.category.name}, ${dayWord(expense.spentOn)}`
              : "Opening"}
          </DialogDescription>
        </DialogHeader>
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={
            <Loading>
              <FactsSkeleton rows={4} />
            </Loading>
          }
        />
        <ChangeError error={setting.error ?? removing.error} />
        {expense ? (
          <div className="grid gap-4">
            <dl className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["Branch", expense.branch.name],
                  ["Recorded by", expense.by ?? "Someone no longer here"],
                  ["Note", expense.note ?? "None"],
                ] as const
              ).map(([label, value]) => (
                <div
                  key={label}
                  className={`grid min-w-0 gap-0.5 ${label === "Note" ? "sm:col-span-2" : ""}`}
                >
                  <dt className="type-help">{label}</dt>
                  <dd className="type-body [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {expense.edited && !expense.deleted ? (
              <p className="type-help">
                Changed since it was recorded. The audit trail has what it said
                before.
              </p>
            ) : null}
            {expense.deleted ? (
              <p className="type-body text-warning font-semibold [overflow-wrap:anywhere]">
                Deleted{expense.deleted.by ? ` by ${expense.deleted.by}` : ""}:{" "}
                {expense.deleted.reason}
              </p>
            ) : null}
            {expense.hasPhoto ? (
              <div className="max-h-[50dvh] overflow-auto rounded-control border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- a private file from the API: never cached or optimised */}
                <img
                  src={`/api/v1/businesses/${businessId}/expenses/${expense.id}/photo?v=${String(version)}`}
                  alt="The receipt for this expense"
                  className="mx-auto block max-w-full"
                />
              </div>
            ) : (
              <p className="type-help">No photo of the receipt.</p>
            )}
            {live ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <input
                  ref={input}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  aria-label="Choose a photo of the receipt"
                  tabIndex={-1}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file)
                      void setPhoto({ businessId, file, id: expense.id }).then(
                        () => {
                          setVersion((n) => n + 1);
                        },
                      );
                  }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={setting.isLoading}
                  onClick={() => input.current?.click()}
                >
                  {setting.isLoading
                    ? "Sending"
                    : expense.hasPhoto
                      ? "Change the photo"
                      : "Add a photo"}
                </Button>
                {expense.hasPhoto ? (
                  <ConfirmButton
                    variant="ghost"
                    size="sm"
                    disabled={removing.isLoading}
                    title="Remove this photo?"
                    ask="The expense stays, without its receipt. The photo cannot be brought back."
                    confirmLabel="Remove the photo"
                    onConfirm={async () =>
                      (await removePhoto({ businessId, id: expense.id })).error
                    }
                  >
                    Remove the photo
                  </ConfirmButton>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
          {live ? (
            <>
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => {
                  onDelete(expense);
                }}
              >
                Delete
              </Button>
              <Button
                onClick={() => {
                  onChange(expense);
                }}
              >
                Change
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** UI-SPEC item 244: what the business spends on, as it names it. */
function Categories({
  businessId,
  categories,
  onClose,
}: {
  businessId: string;
  categories: ExpenseCategoryView[];
  onClose: () => void;
}) {
  const id = useId();
  const [save, saving] = useSaveExpenseCategoryMutation();
  const [archive, archiving] = useArchiveExpenseCategoryMutation();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<null | {
    id: string;
    name: string;
  }>(null);
  const add = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) return;
    void save({ adding: true, businessId, id: newId(), name }).then(
      (result) => {
        if (!result.error) setName("");
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Expense categories</DialogTitle>
          <DialogDescription>
            What you spend on. An archived category is offered for no new
            expense; those that used it keep it.
          </DialogDescription>
        </DialogHeader>
        <ChangeError error={saving.error ?? archiving.error} />
        <ul className="grid gap-2">
          {categories.map((category) => (
            <li
              key={category.id}
              className="list-line grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            >
              {renaming?.id === category.id ? (
                <form
                  className="grid gap-2 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save({
                      adding: false,
                      businessId,
                      id: category.id,
                      name: renaming.name,
                    }).then((result) => {
                      if (!result.error) setRenaming(null);
                    });
                  }}
                >
                  <Input
                    placeholder="Transport"
                    aria-label={`New name for ${category.name}`}
                    value={renaming.name}
                    maxLength={60}
                    autoComplete="off"
                    onChange={(event) => {
                      setRenaming({
                        id: category.id,
                        name: event.target.value,
                      });
                    }}
                  />
                  <Button type="submit" size="sm" disabled={saving.isLoading}>
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenaming(null);
                    }}
                  >
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <p className="type-body min-w-0 [overflow-wrap:anywhere]">
                    {category.name}
                    {category.archived ? (
                      <span className="type-help"> (archived)</span>
                    ) : null}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {category.archived ? null : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRenaming({ id: category.id, name: category.name });
                        }}
                      >
                        Rename
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={archiving.isLoading}
                      onClick={() => {
                        void archive({
                          archived: !category.archived,
                          businessId,
                          id: category.id,
                        });
                      }}
                    >
                      {category.archived ? "Bring back" : "Archive"}
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
        <form
          onSubmit={add}
          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        >
          <Field>
            <FieldLabel htmlFor={`${id}-new`}>Add a category</FieldLabel>
            <Input
              placeholder="Utilities"
              id={`${id}-new`}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={saving.isLoading}>
            Add
          </Button>
        </form>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Done</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Doing =
  | { expense: ExpenseView | null; kind: "form" }
  | { expense: ExpenseView; kind: "delete" }
  | { id: string; kind: "record" }
  | { kind: "categories" }
  | null;

/**
 * UI-SPEC item 243: the business's expenses. A register by day with what
 * the filter comes to, each one's record, and the form to add or change
 * one. Deleted ones are kept, with why, and shown on their own.
 */
export function Expenses({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const today = todayInGhana();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [deleted, setDeleted] = useState(false);
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const [doing, setDoing] = useState<Doing>(null);
  const { open } = useBranch(me, "");
  const categories = useExpenseCategoriesQuery(businessId);
  const filter: ExpenseQuery = {
    ...(after ? { after } : {}),
    limit,
    ...(branchId ? { branchId } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(deleted ? { deleted: "1" as const } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const found = useExpensesQuery({ businessId, ...filter });
  const rows = found.data?.expenses ?? [];
  const manages = me.status === "APPROVED";
  const close = () => {
    setDoing(null);
  };
  /** A change of filter starts again from the first page. */
  const choose = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      set(value);
      setAfter(undefined);
    };
  };

  return (
    <>
      <PeriodChip
        max={today}
        value={{ from, to }}
        presets={presets(today)}
        onChange={(next) => {
          choose(setFrom)(next.from);
          setTo(next.to);
        }}
      />
      <section className="grid gap-4">
        <div className="grid gap-1">
          <h1 className="sr-only">Expenses</h1>
          {manages ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                onClick={() => {
                  setDoing({ expense: null, kind: "form" });
                }}
              >
                Record an expense
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setDoing({ kind: "categories" });
                }}
              >
                Categories
              </Button>
            </div>
          ) : null}
          <p className="type-help max-w-prose">
            What the business spends: rent, wages, transport and the like. It is
            your own record, and it is taken off what you sold to show your
            profit.
          </p>
        </div>

        <div className="list-filters grid gap-3">
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
            <SelectField
              id={`${id}-category`}
              value={categoryId}
              onChange={(next) => {
                choose(setCategoryId)(next);
              }}
            >
              <option value="">All categories</option>
              {(categories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
          </Field>
          {open.length > 1 ? (
            <BranchSelect
              all
              open={open}
              value={branchId}
              onChange={choose(setBranchId)}
            />
          ) : null}
        </div>
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Show"
        >
          {([false, true] as const).map((option) => (
            <Button
              key={String(option)}
              size="sm"
              variant={deleted === option ? "default" : "outline"}
              aria-pressed={deleted === option}
              onClick={() => {
                choose(setDeleted)(option);
              }}
            >
              {option ? "Deleted" : "Expenses"}
            </Button>
          ))}
        </div>

        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          empty={
            found.data && rows.length === 0
              ? deleted
                ? "No deleted expense in these days."
                : "No expense recorded in these days."
              : undefined
          }
          skeleton={
            <Loading>
              <Skeleton className="h-9 w-72" />
              <TableSkeleton
                columns={["Day", "Category", "Note", "Branch", "Amount"]}
                right={["Amount"]}
              />
            </Loading>
          }
        />
        {found.data && rows.length > 0 ? (
          <>
            <p className="type-amount">
              {money(found.data.total)}{" "}
              <span className="type-help">
                {deleted ? "deleted, in " : "spent, in "}
                {found.data.count === 1
                  ? "1 expense"
                  : `${found.data.count.toLocaleString("en-GH")} expenses`}
              </span>
            </p>
            <ul className="grid gap-3 @[50rem]/main:hidden">
              {rows.map((row) => (
                <li key={row.id} className="list-line grid gap-0.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <button
                      type="button"
                      className="type-body min-w-0 text-left font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
                      onClick={() => {
                        setDoing({ id: row.id, kind: "record" });
                      }}
                    >
                      {row.category.name}
                    </button>
                    <span className="type-body flex-none font-semibold">
                      {money(row.amount)}
                    </span>
                  </div>
                  <p className="type-help [overflow-wrap:anywhere]">
                    {dayWord(row.spentOn)}
                    {open.length > 1 ? `, ${row.branch.name}` : ""}
                    {row.hasPhoto ? ", with a photo" : ""}
                  </p>
                  {row.note ? (
                    <p className="type-help line-clamp-1 [overflow-wrap:anywhere]">
                      {row.note}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
            <Table className="hidden @[50rem]/main:table">
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="w-2/5">Note</TableHead>
                  {open.length > 1 ? <TableHead>Branch</TableHead> : null}
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap">
                      {dayWord(row.spentOn)}
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal">
                      <button
                        type="button"
                        className="text-left font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
                        onClick={() => {
                          setDoing({ id: row.id, kind: "record" });
                        }}
                      >
                        {row.category.name}
                      </button>
                      {row.hasPhoto ? (
                        <Badge variant="outline" className="ml-2">
                          Photo
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="w-2/5 max-w-0">
                      <span
                        className="line-clamp-1 max-w-[90%] min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                        title={row.note ?? undefined}
                      >
                        {row.note ?? ""}
                      </span>
                    </TableCell>
                    {open.length > 1 ? (
                      <TableCell>
                        <span
                          className="line-clamp-1 max-w-40 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                          title={row.branch.name}
                        >
                          {row.branch.name}
                        </span>
                      </TableCell>
                    ) : null}
                    <TableCell className="text-right font-semibold whitespace-nowrap">
                      {money(row.amount)}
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
          words={{ first: "Newest first", more: "Older" }}
        />

        {doing?.kind === "form" ? (
          <ExpenseForm
            businessId={businessId}
            categories={categories.data ?? []}
            expense={doing.expense}
            me={me}
            onClose={close}
          />
        ) : null}
        {doing?.kind === "record" ? (
          <ExpenseRecord
            businessId={businessId}
            expenseId={doing.id}
            manages={manages}
            onClose={close}
            onChange={(expense) => {
              setDoing({ expense, kind: "form" });
            }}
            onDelete={(expense) => {
              setDoing({ expense, kind: "delete" });
            }}
          />
        ) : null}
        {doing?.kind === "delete" ? (
          <DeleteExpense
            businessId={businessId}
            expense={doing.expense}
            onClose={close}
          />
        ) : null}
        {doing?.kind === "categories" ? (
          <Categories
            businessId={businessId}
            categories={categories.data ?? []}
            onClose={close}
          />
        ) : null}
      </section>
    </>
  );
}
