"use client";

import { can, type CustomerImportPlan, type MembershipView } from "@omari/core";
import { useId, useRef, useState } from "react";

import { ChangeError } from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useImportCustomersMutation } from "@/redux/customers-api";

/** One megabyte, as the API takes. */
const MAX_BYTES = 1024 * 1024;

const count = (n: number, one: string, many: string) =>
  `${String(n)} ${n === 1 ? one : many}`;

/** The owner's word, exactly as it is asked for (design 7.18). */
export const ATTESTATION =
  "These customers gave their numbers to my business and agreed to be on its customer list.";

function Problems({ plan }: { plan: CustomerImportPlan }) {
  if (plan.problems.length === 0) return null;
  return (
    <section className="grid gap-2 sm:max-w-2xl">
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
          <li key={problem.line} className="grid gap-0.5 border-b pb-2">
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
  const input = useRef<HTMLInputElement>(null);
  const [run, state] = useImportCustomersMutation();
  const [file, setFile] = useState<{ csv: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [plan, setPlan] = useState<CustomerImportPlan | null>(null);
  const [attested, setAttested] = useState(false);
  const [done, setDone] = useState(false);

  if (!can(me.role, "customer.import"))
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
    <section className="grid gap-5">
      <p className="type-help">
        <ButtonLink variant="link" size="sm" href={base}>
          All customers
        </ButtonLink>
      </p>
      <div className="grid gap-1">
        <h1 className="type-page-title">Import customers</h1>
        <p className="type-help max-w-prose">
          Add many customers at once from a spreadsheet saved as CSV, with a
          first row that names a column &quot;name&quot; and a column
          &quot;phone&quot;. One customer a row.
        </p>
      </div>
      <ChangeError error={state.error} />
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}

      {done && plan ? (
        <>
          <Alert variant="success">
            <AlertTitle>
              {(plan.added ?? 0) > 0
                ? `${count(plan.added ?? 0, "customer", "customers")} added`
                : "Nobody was added"}
            </AlertTitle>
            <AlertDescription className="[overflow-wrap:anywhere]">
              From {file?.name ?? "your file"}.
              {plan.existing > 0
                ? ` ${count(plan.existing, "was", "were")} already here and left as they are.`
                : ""}
            </AlertDescription>
          </Alert>
          <Problems plan={plan} />
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={base}>See your customers</ButtonLink>
            <Button variant="outline" onClick={again}>
              Import another file
            </Button>
          </div>
        </>
      ) : plan ? (
        <>
          <section className="grid gap-2 sm:max-w-2xl">
            <h2 className="type-section-title [overflow-wrap:anywhere]">
              What {file?.name ?? "this file"} will do
            </h2>
            <ul className="type-body grid list-disc gap-1 pl-5">
              <li>
                {count(plan.valid, "customer", "customers")} will be added.
              </li>
              {plan.existing > 0 ? (
                <li>
                  {count(plan.existing, "is", "are")} already in your customers
                  and will be left as they are.
                </li>
              ) : null}
            </ul>
            <p className="type-help">Nothing has been added yet.</p>
          </section>
          <Problems plan={plan} />
          {plan.valid > 0 ? (
            <label
              htmlFor={`${id}-attest`}
              className="type-body flex min-h-11 max-w-prose items-start gap-2"
            >
              <Checkbox
                id={`${id}-attest`}
                className="mt-1"
                checked={attested}
                onCheckedChange={(on) => {
                  setAttested(on);
                }}
              />
              <span>{ATTESTATION}</span>
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={plan.valid === 0 || !attested || state.isLoading}
              onClick={() => {
                if (file) send(file.csv, true);
              }}
            >
              {state.isLoading
                ? "Importing"
                : `Import ${count(plan.valid, "customer", "customers")}`}
            </Button>
            <Button variant="outline" onClick={again}>
              Choose another file
            </Button>
          </div>
          {plan.valid > 0 && !attested ? (
            <p className="type-help">
              Tick the box above to import: Omari keeps that you said so.
            </p>
          ) : null}
        </>
      ) : (
        <div className="grid justify-items-start gap-2 rounded-control border border-dashed p-4">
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
            Choose a CSV file
          </Button>
          <p className="type-help">
            Up to 5,000 customers and 1 MB. A number you already have is left as
            it is.
          </p>
          {state.isLoading ? (
            <p className="type-help">Reading the file</p>
          ) : null}
        </div>
      )}
    </section>
  );
}
