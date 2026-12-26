"use client";

import {
  can,
  type ImportPlan,
  type ImportProblem,
  type MembershipView,
} from "@omari/core";
import { Download } from "lucide-react";
import { useId, useState } from "react";

import { BackTo, FactList } from "@/components/business/detail";
import { ChangeError } from "@/components/business/shared";
import { DropSheet, SheetFigures, Steps } from "@/components/import-steps";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useBranchesQuery } from "@/redux/business-api";
import { useImportProductsMutation } from "@/redux/catalogue-api";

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
    <section className="panel grid gap-3">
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
          <li key={at} className="list-line grid gap-0.5">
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

/** The columns Omari reads, so a sheet can be put right before it is sent. */
const COLUMNS: { example: string; name: string; needed?: boolean }[] = [
  { example: "Milo 400g", name: "name", needed: true },
  { example: "45.50", name: "price", needed: true },
  { example: "Drinks", name: "category" },
  { example: "Size 38", name: "variant" },
  { example: "piece", name: "counted_in" },
  { example: "carton", name: "sold_as" },
  { example: "24", name: "holds" },
  { example: "6001068627301", name: "barcode" },
  { example: "36", name: "opening_stock" },
  { example: "38.00", name: "cost" },
];

/** What will come with the products: categories, stock, and what is left alone. */
function Details({
  branch,
  plan,
}: {
  branch: string | undefined;
  plan: ImportPlan;
}) {
  const names = plan.skipped.slice(0, 5).map((row) => row.name);
  return (
    <FactList
      rows={[
        [
          "Ways they are sold",
          plan.units > 0 ? count(plan.units, "way", "ways") : null,
        ],
        [
          "New categories",
          plan.newCategories.length > 0 ? plan.newCategories.join(", ") : null,
        ],
        [
          "Open with stock",
          plan.withStock > 0
            ? `${count(plan.withStock, "item", "items")}${branch ? ` at ${branch}` : ""}`
            : null,
        ],
        [
          "Left as they are",
          names.length > 0
            ? `${names.join(", ")}${plan.skipped.length > 5 ? " and more" : ""}`
            : null,
        ],
      ]}
    />
  );
}

const figuresOf = (plan: ImportPlan, done: boolean) => [
  { label: "Rows read", value: plan.rows },
  {
    label: done ? "Products added" : "Products to add",
    tone: "good" as const,
    value: plan.products,
  },
  { label: "Already here", value: plan.skipped.length },
  { label: "Rows to fix", tone: "bad" as const, value: plan.problemCount },
];

/**
 * UI-SPEC 4.2 items 81 to 83: import products from a sheet, one step on the
 * screen at a time. Put the file in, see what it will do as figures with
 * every problem by its line, then import. Nothing is written until then.
 */
export function ImportProducts({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/products`;
  const branches = useBranchesQuery(businessId);
  const [run, state] = useImportProductsMutation();
  const [file, setFile] = useState<{ csv: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string>();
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

  const send = (csv: string, commit: boolean, branch = chosen) => {
    void run({
      businessId,
      commit,
      csv,
      ...(branch ? { branchId: branch } : {}),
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
    setProblem(undefined);
    state.reset();
  };
  const take = (picked: File | undefined) => {
    if (!picked) return;
    again();
    if (picked.size > MAX_BYTES) {
      setProblem(
        "That file is over 2 MB. Split it into smaller sheets of up to 5,000 rows.",
      );
      return;
    }
    void picked.text().then((csv) => {
      setFile({ csv, name: picked.name });
      // Looking changes nothing: it only says what the sheet would do.
      send(csv, false);
    });
  };

  return (
    <section className="grid gap-4">
      <BackTo href={base}>Back to products</BackTo>
      <h1 className="sr-only">Import products</h1>
      <Steps at={done ? 3 : plan ? 1 : 0} steps={["Upload", "Check", "Done"]} />
      <ChangeError error={state.error} />

      {plan && file ? (
        <>
          <SheetFigures
            name={file.name}
            note={
              done
                ? plan.products > 0
                  ? "Imported. They are in your products now."
                  : "Nothing was added."
                : "Checked. Nothing has been added yet."
            }
            figures={figuresOf(plan, done)}
          >
            <Details plan={plan} branch={branchName} />
            {!done && plan.withStock > 0 && open.length > 1 ? (
              <Field className="sm:max-w-sm">
                <FieldLabel htmlFor={`${id}-branch`}>
                  Which branch is the stock at?
                </FieldLabel>
                <SelectField
                  id={`${id}-branch`}
                  value={chosen}
                  onChange={(next) => {
                    setBranchId(next);
                    send(file.csv, false, next);
                  }}
                >
                  {open.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </SelectField>
              </Field>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t pt-5">
              {done ? (
                <ButtonLink href={base}>See your products</ButtonLink>
              ) : (
                <Button
                  disabled={plan.products === 0 || state.isLoading}
                  onClick={() => {
                    send(file.csv, true);
                  }}
                >
                  {state.isLoading
                    ? "Working"
                    : `Import ${count(plan.products, "product", "products")}`}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={state.isLoading}
                onClick={again}
              >
                {done ? "Import another file" : "Choose another file"}
              </Button>
            </div>
          </SheetFigures>
          <Problems plan={plan} />
        </>
      ) : (
        <div className="grid items-start gap-4 @[52rem]/main:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="panel grid gap-4">
            <h2 className="type-section-title">Upload your sheet</h2>
            <DropSheet
              busy={state.isLoading}
              limit="A CSV file, up to 5,000 rows and 2 MB"
              problem={problem}
              onFile={take}
            />
          </section>
          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h2 className="type-section-title">What goes in it</h2>
              <p className="type-help">
                One row for each way a product is sold. The template has every
                column.
              </p>
            </div>
            <ul className="grid">
              {COLUMNS.map(({ example, name, needed }) => (
                <li
                  key={name}
                  className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0"
                >
                  <span className="type-identifier">
                    {name}
                    {needed ? (
                      <Badge variant="outline" className="ml-2">
                        Needed
                      </Badge>
                    ) : null}
                  </span>
                  <span className="type-help">{example}</span>
                </li>
              ))}
            </ul>
            <ButtonLink
              variant="outline"
              href={`/api/v1/businesses/${businessId}/imports/products/template`}
              prefetch={false}
              download
            >
              <Download aria-hidden />
              Download the template
            </ButtonLink>
          </section>
        </div>
      )}
    </section>
  );
}
