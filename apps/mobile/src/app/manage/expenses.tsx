import { expenseDayProblem, type ExpenseView, Money, newId } from "@omari/core";
import { router } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { typedCedis } from "../../lib/credit";
import { formatDate } from "../../lib/format";
import { manage, useDevice } from "../../lib/runtime";
import { Choice, PhotoField } from "../../ui/apply";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  MoneyLine,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const today = () => dayOf(new Date());
const yesterday = () => dayOf(new Date(Date.now() - 86_400_000));
const dayWord = (day: string) => formatDate(new Date(`${day}T12:00:00Z`));

type Doing =
  { expense: ExpenseView; kind: "delete" | "open" } | { kind: "add" } | null;

/**
 * UI-SPEC 4.8 item 229: this month's expenses and what they come to, a
 * form to add one for this phone's branch, and each one with a photo of
 * its receipt and a way to delete it, saying why. Online only.
 *
 * ponytail: a photo is added here and looked at on the web; changing an
 * expense, other branches and the categories themselves are on the web.
 */
export default function Expenses() {
  const business = useBusiness();
  const device = useDevice();
  const id = business?.businessId ?? "";
  const from = `${today().slice(0, 8)}01`;
  const [more, setMore] = useState<ExpenseView[]>([]);
  const [next, setNext] = useState<null | string>();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState<Doing>(null);
  const { data, problem, reload } = useRemote(async () => {
    setMore([]);
    setNext(undefined);
    return manage.expenses(id, from);
  }, id);
  const categories = useRemote(() => manage.expenseCategories(id), id);

  // The form. One id for it: sent twice, it is one expense.
  const [expenseId, setExpenseId] = useState(newId);
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<null | string>(null);
  const [when, setWhen] = useState<"other" | "today" | "yesterday">("today");
  const [typedDay, setTypedDay] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{
    amount?: string;
    day?: string;
    reason?: string;
  }>({});

  const rows = [...(data?.expenses ?? []), ...more];
  const after = next === undefined ? data?.next : next;
  const manages = business?.status === "APPROVED";
  const back = () => {
    setFailure(undefined);
    if (doing) setDoing(null);
    else router.back();
  };
  const loadMore = () => {
    if (!after) return;
    setLoading(true);
    manage
      .expenses(id, from, after)
      .then(
        (page) => {
          setMore((held) => [...held, ...page.expenses]);
          setNext(page.next);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setLoading(false);
      });
  };
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .catch((error: unknown) => {
        setFailure(failureText(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const save = () => {
    const pesewas = typedCedis(amount);
    const spentOn =
      when === "today"
        ? today()
        : when === "yesterday"
          ? yesterday()
          : typedDay;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(spentOn)
      ? expenseDayProblem(spentOn, today())
      : "Enter the day as year, month and day, such as 2026-11-05.";
    setProblems({
      ...(pesewas === null
        ? { amount: "Enter what was spent, such as 50 or 120.50." }
        : {}),
      ...(day ? { day } : {}),
    });
    if (pesewas === null || day) return;
    if (!categoryId) {
      setFailure("Choose what it was for.");
      return;
    }
    run(async () => {
      const made = await manage.recordExpense(id, {
        amount: pesewas,
        branchId: device?.branchId ?? "",
        categoryId,
        id: expenseId,
        note: note.trim() || null,
        spentOn,
      });
      setExpenseId(newId());
      setAmount("");
      setNote("");
      setWhen("today");
      setTypedDay("");
      await reload();
      toast("Expense recorded.");
      // Its record is where a photo of the receipt is added.
      setDoing({ expense: made, kind: "open" });
    });
  };

  if (doing?.kind === "add")
    return (
      <Screen
        title="Record an expense"
        onBack={back}
        footer={<Button label="Save" busy={busy} onPress={save} />}
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Field
          placeholder="45.00"
          label="Amount, in cedis"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          maxLength={14}
          error={problems.amount}
        />
        {categories.data ? (
          <Choice
            label="What it was for"
            value={categoryId}
            onChange={setCategoryId}
            options={categories.data
              .filter((category) => !category.archived)
              .map((category) => ({
                label: category.name,
                value: category.id,
              }))}
          />
        ) : categories.problem ? (
          <LoadProblem
            text={categories.problem}
            onRetry={() => void categories.reload()}
          />
        ) : (
          <Loading label="Finding your categories" />
        )}
        <Choice
          label="Day it was spent"
          value={when}
          onChange={setWhen}
          options={[
            { label: "Today", value: "today" },
            { label: "Yesterday", value: "yesterday" },
            { label: "Another day", value: "other" },
          ]}
        />
        {when === "other" ? (
          <Field
            label="The day, as year-month-day"
            value={typedDay}
            onChangeText={setTypedDay}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            help="Such as 2026-11-05."
            error={problems.day}
          />
        ) : null}
        <Field
          placeholder="Bought cleaning supplies at Makola Market"
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={300}
          help="Such as who was paid, or what was bought."
        />
      </Screen>
    );

  if (doing?.kind === "delete") {
    const { expense } = doing;
    return (
      <Screen
        title="Delete the expense"
        onBack={back}
        footer={
          <Button
            label="Delete the expense"
            busy={busy}
            onPress={() => {
              if (reason.trim().length < 3) {
                setProblems({ reason: "Say why, in a few words." });
                return;
              }
              setProblems({});
              run(async () => {
                await manage.deleteExpense(id, expense.id, reason.trim());
                setReason("");
                setDoing(null);
                await reload();
                toast("Expense deleted.");
              });
            }}
          />
        }
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Body>
          {`${cedis(expense.amount)} for ${expense.category.name}, ${dayWord(expense.spentOn)}. It stops counting in your totals and reports, and stays on record with your reason.`}
        </Body>
        <Field
          placeholder="Entered twice by mistake"
          label="Reason"
          value={reason}
          onChangeText={setReason}
          maxLength={300}
          error={problems.reason}
        />
      </Screen>
    );
  }

  if (doing?.kind === "open") {
    const { expense } = doing;
    return (
      <Screen title={`${cedis(expense.amount)} spent`} onBack={back}>
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <MoneyLine label="What it was for" amount={expense.category.name} />
        <MoneyLine label="Day" amount={dayWord(expense.spentOn)} />
        <MoneyLine label="Branch" amount={expense.branch.name} />
        {expense.note ? <Body>{expense.note}</Body> : null}
        <Body muted>
          {`Recorded by ${expense.by ?? "someone no longer here"}.${
            expense.edited
              ? " Changed since; the audit trail has what it said before."
              : ""
          }`}
        </Body>
        {manages ? (
          <>
            <PhotoField
              label="Photo of the receipt"
              help="A clear photo of the receipt or the paper you were given. It is kept privately, and opened on Omari on the web."
              added={expense.hasPhoto}
              onPhoto={async (photo) => {
                const kept = await manage.setExpensePhoto(
                  id,
                  expense.id,
                  photo,
                );
                setDoing({ expense: kept, kind: "open" });
                void reload();
              }}
            />
            <Button
              label="Delete this expense"
              tone="text"
              onPress={() => {
                setReason("");
                setProblems({});
                setDoing({ expense, kind: "delete" });
              }}
            />
          </>
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen
      title="Expenses"
      onBack={back}
      onRefresh={reload}
      {...(manages
        ? {
            footer: (
              <Button
                label="Record an expense"
                onPress={() => {
                  setFailure(undefined);
                  setProblems({});
                  setDoing({ kind: "add" });
                }}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : null}
      {data === null ? (
        problem ? null : (
          <Loading label="Adding up your expenses" />
        )
      ) : (
        <>
          <MoneyLine
            total
            label={`Spent this month, in ${String(data.count)} ${data.count === 1 ? "expense" : "expenses"}`}
            amount={cedis(data.total)}
          />
          <SectionTitle>This month</SectionTitle>
          {rows.length === 0 ? (
            <Body muted>No expense recorded this month.</Body>
          ) : (
            rows.map((row) => (
              <Row
                key={row.id}
                title={`${cedis(row.amount)}, ${row.category.name}`}
                detail={[
                  dayWord(row.spentOn),
                  row.note,
                  row.hasPhoto ? "With a photo" : null,
                ]
                  .filter(Boolean)
                  .join(". ")}
                onPress={() => {
                  setFailure(undefined);
                  setDoing({ expense: row, kind: "open" });
                }}
              />
            ))
          )}
          {after ? (
            <Button
              label="Older"
              tone="secondary"
              busy={loading}
              onPress={loadMore}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}
