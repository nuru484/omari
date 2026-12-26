"use client";

import { type SiteContact, zSiteContact } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useSaveSiteContactMutation,
  useSiteContactQuery,
} from "@/redux/console-api";

const FIELDS: {
  help?: string;
  key: keyof SiteContact;
  label: string;
  placeholder: string;
  type?: "email" | "tel";
}[] = [
  {
    key: "phone",
    label: "Phone number",
    placeholder: "+233 24 123 4567",
    type: "tel",
  },
  {
    help: "The number that opens when a visitor presses WhatsApp.",
    key: "whatsapp",
    label: "WhatsApp number",
    placeholder: "024 123 4567",
    type: "tel",
  },
  {
    key: "email",
    label: "Email",
    placeholder: "hello@example.com",
    type: "email",
  },
  {
    key: "hours",
    label: "Opening hours",
    placeholder: "Mon to Sat: 8am to 6pm",
  },
  { key: "address", label: "Address", placeholder: "Osu, Accra" },
  {
    help: "In Google Maps, press and hold (or right-click) your place, and copy the two numbers.",
    key: "mapPoint",
    label: "Place on the map",
    placeholder: "5.58, -0.19",
  },
];

const EMPTY: Record<keyof SiteContact, string> = {
  address: "",
  email: "",
  hours: "",
  mapPoint: "",
  phone: "",
  whatsapp: "",
};

function ContactForm({ saved }: { saved: null | SiteContact }) {
  const id = useId();
  const [save, state] = useSaveSiteContactMutation();
  const [typed, setTyped] = useState({ ...EMPTY, ...saved });
  const [problems, setProblems] = useState<Record<string, string>>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = zSiteContact.safeParse(typed);
    setProblems(
      Object.fromEntries(
        (checked.error?.issues ?? []).map((issue) => [
          String(issue.path[0]),
          `${issue.message}.`,
        ]),
      ),
    );
    if (checked.success) void save(checked.data);
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <ChangeError error={state.error} />
      {state.isSuccess ? (
        <Alert variant="success">
          <AlertDescription>
            Saved. The website shows it within ten minutes.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-5 sm:grid-cols-2">
        {FIELDS.map(({ help, key, label, placeholder, type = "text" }) => (
          <Field key={key} {...(problems[key] ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
            <Input
              id={`${id}-${key}`}
              type={type}
              placeholder={placeholder}
              value={typed[key]}
              aria-invalid={problems[key] ? true : undefined}
              onChange={(event) => {
                const { value } = event.target;
                setTyped((now) => ({ ...now, [key]: value }));
              }}
            />
            {problems[key] ? (
              <FieldError>{problems[key]}</FieldError>
            ) : help ? (
              <FieldDescription>{help}</FieldDescription>
            ) : null}
          </Field>
        ))}
      </div>
      <div>
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Saving" : "Save"}
        </Button>
      </div>
    </form>
  );
}

/** How the public site says to reach Omari: its header, footer and contact page. */
export function Website() {
  const contact = useSiteContactQuery();
  return (
    <section className="panel grid max-w-4xl gap-5">
      <div className="grid gap-1">
        <h1 className="type-section-title">Contact details on the website</h1>
        <p className="type-help max-w-[60ch]">
          Shown at the top and foot of every page, and on Contact and FAQ.
        </p>
      </div>
      <ListState
        error={contact.error}
        loading={contact.isLoading}
        onRetry={() => void contact.refetch()}
      />
      {contact.data === null ? (
        <Alert variant="warning">
          <AlertTitle>The website shows made-up details</AlertTitle>
          <AlertDescription>
            Visitors cannot reach you until you fill these in. Search engines
            such as Google are also kept off the site until then.
          </AlertDescription>
        </Alert>
      ) : null}
      {contact.data === undefined ? null : <ContactForm saved={contact.data} />}
    </section>
  );
}
