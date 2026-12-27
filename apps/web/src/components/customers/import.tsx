"use client";

import { can, type CustomerImportPlan, type MembershipView } from "@omari/core";
import { Download } from "lucide-react";
import { useId, useState } from "react";

import { BackTo } from "@/components/business/detail";
import { ChangeError } from "@/components/business/shared";
import { DropSheet, SheetFigures, Steps } from "@/components/import-steps";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useImportCustomersMutation } from "@/redux/customers-api";

/** One megabyte, as the API takes. */
const MAX_BYTES = 1024 * 1024;

/** The columns of a sheet, as the template has them. */
const COLUMNS = [
  { example: "Ama Mensah", name: "name", needed: true },
  { example: "024 123 4567", name: "phone", needed: true },
  { example: "What they owe you, 120.50", name: "owes", needed: false },
] as const;

const count = (n: number, one: string, many: string) =>
  `${String(n)} ${n === 1 ? one : many}`;

/** The owner's word, exactly as it is asked for (design 7.18). */
export const ATTESTATION =
  "These customers gave their numbers to my business and agreed to be on its customer list.";

function Problems({ plan }: { plan: CustomerImportPlan }) {
  if (plan.problems.length === 0) return null;
  return (
    <section className="panel grid gap-2">
      <h2 className="type-section-title">
        {count(
          plan.problems.length,
          "row cannot be used",
          "rows cannot be used",
        )}
      </h2>
      <p className="type-help">
        Put them right in your sheet and import it again: who is already here is
        left as they are.
        {plan.problems.length >= 100 ? " The first 100 are shown." : ""}
      </p>
      <ul className="grid gap-2">
        {plan.problems.map((problem) => (
          <li key={problem.line} className="list-line grid gap-0.5">
            <p className="type-help">Line {problem.line}</p>
            <p className="type-body [overflow-wrap:anywhere]">
              {problem.message}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * UI-SPEC 4.7 item 208: bring a sheet of customers in. Choose the file, see
 * what it will do, then give your word that these customers agreed and
 * import. Nothing is written until the last step.
 */
export function ImportCustomers({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const base = `/app/b/${businessId}/customers`;
  const [run, state] = useImportCustomersMutation();
  const [file, setFile] = useState<{ csv: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [plan, setPlan] = useState<CustomerImportPlan | null>(null);
  const [attested, setAttested] = useState(false);
  const [done, setDone] = useState(false);

  if (!can(me, "customer.import"))
    return (
      <Alert variant="warning">
        <AlertDescription>
          Bringing in a customer list is for the owner.
        </AlertDescription>
      </Alert>
    );

  const send = (csv: string, commit: boolean) => {
    void run({ attested, businessId, commit, csv }).then((result) => {
      if (!result.data) return;
      setPlan(result.data);
      setDone(commit);
    });
  };
  const take = (picked: File | undefined) => {
    setPlan(null);
    setDone(false);
    setAttested(false);
    state.reset();
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      setFile(null);
      setProblem(
        "That file is over 1 MB. Split it into sheets of up to 5,000 customers.",
      );
      return;
    }
    setProblem(undefined);
    void picked.text().then((csv) => {
      setFile({ csv, name: picked.name });
      // Looking changes nothing: it only says what the sheet would do.
      send(csv, false);
    });
  };
  const again = () => {
    setFile(null);
    setPlan(null);
    setDone(false);
    setAttested(false);
    state.reset();
  };

  return (
    <section className="grid gap-4">
      <BackTo href={base} />
      <h1 className="sr-only">Import customers</h1>
      <Steps at={done ? 3 : plan ? 1 : 0} steps={["Upload", "Check", "Done"]} />
      <ChangeError error={state.error} />

      {plan && file ? (
        <>
          <SheetFigures
            name={file.name}
            note={
              done
                ? (plan.added ?? 0) > 0
                  ? "Imported. They are in your customers now."
                  : "Nobody was added."
                : "Checked. Nobody has been added yet."
            }
            figures={[
              {
                label: done ? "Customers added" : "Customers to add",
                tone: "good",
                value: done ? (plan.added ?? 0) : plan.valid,
              },
              { label: "Already here", value: plan.existing },
              {
                label: "Rows to fix",
                tone: "bad",
                value: plan.problems.length,
              },
            ]}
          >
            {!done && plan.valid > 0 ? (
              <label
                htmlFor={`${id}-attest`}
                className="type-body flex min-h-11 items-start gap-3 rounded-control border p-3"
              >
                <Checkbox
                  id={`${id}-attest`}
                  className="mt-1"
                  checked={attested}
                  onCheckedChange={setAttested}
                />
                <span className="grid gap-0.5">
                  {ATTESTATION}
                  <span className="type-help">
                    Tick this to import. Omari keeps that you said so.
                  </span>
                </span>
              </label>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t pt-5">
              {done ? (
                <ButtonLink href={base}>See your customers</ButtonLink>
              ) : (
                <Button
                  disabled={plan.valid === 0 || !attested || state.isLoading}
                  onClick={() => {
                    send(file.csv, true);
                  }}
                >
                  {state.isLoading
                    ? "Importing"
                    : `Import ${count(plan.valid, "customer", "customers")}`}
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
        <div className="grid items-start gap-4 @4xl/main:grid-cols-2">
          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h2 className="type-section-title">Upload your sheet</h2>
              <p className="type-help max-w-prose">
                One customer a row. A number you already have is left as it is.
              </p>
            </div>
            <DropSheet
              busy={state.isLoading}
              limit="A CSV file, up to 5,000 customers and 1 MB"
              problem={problem}
              onFile={take}
            />
          </section>
          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h2 className="type-section-title">What goes in it</h2>
              <p className="type-help">
                The first row names the columns. A number may start with 0, 233
                or +233.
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
              href={`/api/v1/businesses/${businessId}/customers/import/template`}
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
