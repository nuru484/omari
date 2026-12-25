"use client";

import {
  can,
  type ImportPlan,
  type ImportProblem,
  type MembershipView,
} from "@omari/core";
import { type DragEvent, useId, useRef, useState } from "react";

import { ChangeError } from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useBranchesQuery } from "@/redux/business-api";
import { useImportProductsMutation } from "@/redux/catalogue-api";

import { SelectField } from "@/components/ui/select-field";

/** Two megabytes, as the API takes. */
const MAX_BYTES = 2 * 1024 * 1024;

const count = (n: number, one: string, many: string) =>
  `${String(n)} ${n === 1 ? one : many}`;

const quoted = (text: string) =>
  /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

/** The rows that could not be used, as a sheet to put right and send again. */
export const problemsSheet = (problems: readonly ImportProblem[]): string =>
  [
    "line,column,problem",
    ...problems.map((problem) =>
      [String(problem.line), problem.column ?? "", problem.message]
        .map(quoted)
        .join(","),
    ),
  ].join("\r\n");

function Problems({ plan }: { plan: ImportPlan }) {
  if (plan.problemCount === 0) return null;
  const save = () => {
    const url = URL.createObjectURL(
      new Blob([problemsSheet(plan.problems)], { type: "text/csv" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "omari-import-problems.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-section-title">
          {count(
            plan.problemCount,
            "row cannot be used",
            "rows cannot be used",
          )}
        </h2>
        <Button variant="outline" size="sm" onClick={save}>
          Download these problems
        </Button>
      </div>
      <p className="type-help max-w-prose">
        A product with a problem on any of its rows is left out whole. Put the
        rows right in your sheet and import it again: what is already in your
        products is skipped.
        {plan.problemCount > plan.problems.length
          ? ` The first ${String(plan.problems.length)} are shown.`
          : ""}
      </p>
      <ul className="grid gap-2 @[50rem]/main:hidden">
        {plan.problems.map((problem, at) => (
          <li key={at} className="grid gap-0.5 border-b pb-2">
            <p className="type-help">
              {problem.line === 0 ? "The file" : `Line ${String(problem.line)}`}
              {problem.column ? `, ${problem.column}` : ""}
            </p>
            <p className="type-body [overflow-wrap:anywhere]">
              {problem.message}
            </p>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Line</TableHead>
            <TableHead className="w-40">Column</TableHead>
            <TableHead>Problem</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plan.problems.map((problem, at) => (
            <TableRow key={at}>
              <TableCell>
                {problem.line === 0 ? "The file" : problem.line}
              </TableCell>
              <TableCell>{problem.column ?? ""}</TableCell>
              <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                {problem.message}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

/** What the sheet holds, in sentences: what is added, what is skipped. */
function Summary({
  branch,
  done,
  plan,
}: {
  branch: string | undefined;
  done: boolean;
  plan: ImportPlan;
}) {
  const will = done ? "were" : "will be";
  return (
    <ul className="type-body grid list-disc gap-1 pl-5 [overflow-wrap:anywhere]">
      <li>
        {count(plan.products, "product", "products")} {will} added
        {plan.products > 0
          ? `, with ${count(plan.variants, "variant", "variants")} sold ${count(plan.units, "way", "ways")}.`
          : "."}
      </li>
      {plan.withStock > 0 ? (
        <li>
          {count(plan.withStock, "variant opens", "variants open")} with stock
          {branch ? ` at ${branch}` : ""}.
        </li>
      ) : null}
      {plan.newCategories.length > 0 ? (
        <li>
          {count(plan.newCategories.length, "new category", "new categories")}:{" "}
          {plan.newCategories.join(", ")}.
        </li>
      ) : null}
      {plan.skipped.length > 0 ? (
        <li>
          {count(plan.skipped.length, "product is", "products are")} already in
          your products and {done ? "was" : "will be"} left as{" "}
          {plan.skipped.length === 1 ? "it is" : "they are"}:{" "}
          {plan.skipped
            .slice(0, 5)
            .map((row) => row.name)
            .join(", ")}
          {plan.skipped.length > 5 ? " and more." : "."}
        </li>
      ) : null}
    </ul>
  );
}

/**
 * UI-SPEC 4.2 items 81 to 83: import products from a sheet. Choose the
 * file, see what it will do with every problem by its line, then import.
 * Nothing is written until the last step.
 */
export function ImportProducts({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/products`;
  const input = useRef<HTMLInputElement>(null);
  const branches = useBranchesQuery(businessId);
  const [run, state] = useImportProductsMutation();
  const [file, setFile] = useState<{ csv: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [over, setOver] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [done, setDone] = useState(false);
  const open = (branches.data ?? []).filter(
    (branch) => branch.status === "OPEN",
  );
  const chosen = branchId || (open[0]?.id ?? "");
  const branchName = open.find((branch) => branch.id === chosen)?.name;

  if (!can(me.role, "catalogue.manage"))
    return (
      <Alert variant="warning">
        <AlertDescription>
          Importing products is for the owner and managers.
        </AlertDescription>
      </Alert>
    );

  const take = (picked: File | undefined) => {
    setPlan(null);
    setDone(false);
    state.reset();
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      setFile(null);
      setProblem(
        "That file is over 2 MB. Split it into smaller sheets of up to 5,000 rows.",
      );
      return;
    }
    setProblem(undefined);
    void picked.text().then((csv) => {
      setFile({ csv, name: picked.name });
    });
  };
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files[0]);
  };
  const send = (commit: boolean) => {
    if (!file) return;
    void run({
      businessId,
      commit,
      csv: file.csv,
      ...(chosen ? { branchId: chosen } : {}),
    }).then((result) => {
      if (!result.data) return;
      setPlan(result.data);
      setDone(commit);
    });
  };
  const again = () => {
    setFile(null);
    setPlan(null);
    setDone(false);
    state.reset();
  };

  return (
    <section className="grid gap-5">
      <p className="type-help">
        <ButtonLink variant="link" size="sm" href={base}>
          All products
        </ButtonLink>
      </p>
      <div className="grid gap-1">
        <h1 className="type-page-title">Import products</h1>
        <p className="type-help max-w-prose">
          Add many products at once from a spreadsheet saved as CSV. Each row is
          one way a thing is sold; rows with the same name are one product.
        </p>
      </div>
      <ChangeError error={state.error} />

      {done && plan ? (
        <>
          <Alert variant="success">
            <AlertTitle>
              {plan.products > 0
                ? `${count(plan.products, "product", "products")} added`
                : "Nothing was added"}
            </AlertTitle>
            <AlertDescription>
              From {file?.name ?? "your file"}.
            </AlertDescription>
          </Alert>
          <Summary plan={plan} done branch={branchName} />
          <Problems plan={plan} />
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={base}>See your products</ButtonLink>
            <Button variant="outline" onClick={again}>
              Import another file
            </Button>
          </div>
        </>
      ) : plan ? (
        <>
          <section className="grid gap-3">
            <h2 className="type-section-title [overflow-wrap:anywhere]">
              What {file?.name ?? "this file"} will do
            </h2>
            <p className="type-help">
              {count(plan.rows, "row", "rows")} read. Nothing has been added
              yet.
            </p>
            <Summary plan={plan} done={false} branch={branchName} />
          </section>
          <Problems plan={plan} />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={plan.products === 0 || state.isLoading}
              onClick={() => {
                send(true);
              }}
            >
              {state.isLoading
                ? "Importing"
                : `Import ${count(plan.products, "product", "products")}`}
            </Button>
            <Button variant="outline" onClick={again}>
              Choose another file
            </Button>
          </div>
        </>
      ) : (
        <>
          <section className="grid gap-2">
            <h2 className="type-section-title">1. Start from the template</h2>
            <p className="type-help max-w-prose">
              It has the columns Omari reads and four example rows. Only the
              name and the price are needed; leave the rest empty if you do not
              have it.
            </p>
            <div>
              <ButtonLink
                variant="outline"
                href={`/api/v1/businesses/${businessId}/imports/products/template`}
                prefetch={false}
                download
              >
                Download the template
              </ButtonLink>
            </div>
          </section>
          <section className="grid gap-3">
            <h2 className="type-section-title">2. Choose your file</h2>
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => {
                setOver(false);
              }}
              onDrop={drop}
              className={cn(
                "grid justify-items-start gap-2 rounded-control border border-dashed p-4",
                over && "border-primary bg-muted",
              )}
            >
              <input
                ref={input}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Choose a CSV file"
                tabIndex={-1}
                onChange={(event) => {
                  take(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <Button variant="outline" onClick={() => input.current?.click()}>
                {file ? "Choose another file" : "Choose a CSV file"}
              </Button>
              <p className="type-help [overflow-wrap:anywhere]">
                {file ? `Chosen: ${file.name}` : "Or drop the file here."}
              </p>
              {problem ? (
                <p role="alert" className="type-body text-destructive">
                  {problem}
                </p>
              ) : null}
            </div>
            <Field className="sm:max-w-sm">
              <FieldLabel htmlFor={`${id}-branch`}>
                Branch for opening stock
              </FieldLabel>
              <SelectField
                id={`${id}-branch`}
                value={chosen}
                onChange={(next) => {
                  setBranchId(next);
                }}
              >
                {open.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </SelectField>
              <FieldDescription>
                Where the stock in the sheet is. It is not used when the sheet
                has no opening stock.
              </FieldDescription>
            </Field>
          </section>
          <div>
            <Button
              disabled={!file || state.isLoading}
              onClick={() => {
                send(false);
              }}
            >
              {state.isLoading ? "Checking" : "Check the file"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
