"use client";

import { type SiteContact, zSiteContact } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { FactList } from "@/components/business/detail";
import { ListState } from "@/components/business/shared";
import { EditActions, EditPart, saved } from "@/components/edit-part";
import { FactsSkeleton, Loading, PanelSkeleton } from "@/components/skeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

function ContactForm({
  contact,
  onDone,
}: {
  contact: null | SiteContact;
  onDone: () => void;
}) {
  const id = useId();
  const [save, state] = useSaveSiteContactMutation();
  const [typed, setTyped] = useState({ ...EMPTY, ...contact });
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
    if (checked.success)
      void save(checked.data).then((result) => {
        if (result.error) return;
        saved("Saved. The website shows it within ten minutes.");
        onDone();
      });
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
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
      <EditActions
        busy={state.isLoading}
        error={state.error}
        onCancel={onDone}
      />
    </form>
  );
}

/** How the public site says to reach Omari: its header, footer and contact page. */
export function Website() {
  const found = useSiteContactQuery();
  const contact = found.data;
  if (contact === undefined)
    return (
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton action>
              <FactsSkeleton rows={FIELDS.length} />
            </PanelSkeleton>
          </Loading>
        }
      />
    );
  return (
    <div className="grid gap-4">
      <h1 className="sr-only">Website</h1>
      {contact === null ? (
        <Alert variant="warning">
          <AlertTitle>The website shows made-up details</AlertTitle>
          <AlertDescription>
            Visitors cannot reach you until you fill these in. Search engines
            such as Google are also kept off the site until then.
          </AlertDescription>
        </Alert>
      ) : null}
      <EditPart
        title="Contact details on the website"
        help="Shown at the top and foot of every page, and on Contact and FAQ."
        view={
          <FactList
            rows={FIELDS.map(
              ({ key, label }) => [label, contact?.[key] ?? "Not set"] as const,
            )}
          />
        }
      >
        {(done) => <ContactForm contact={contact} onDone={done} />}
      </EditPart>
    </div>
  );
}
