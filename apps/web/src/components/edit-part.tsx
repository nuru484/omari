"use client";

import { Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { type CallError, ChangeError } from "@/components/business/shared";
import { Button } from "@/components/ui/button";

/**
 * A part of a page that is read until someone chooses to change it: what
 * it holds as plain facts, and a button that puts the form in its place.
 * Saving or giving up brings the facts back.
 */
export function EditPart({
  action = "Edit",
  children,
  editable = true,
  help,
  title,
  view,
}: {
  /** The button's word. */
  action?: string;
  /** The form; `done` puts the facts back. */
  children: (done: () => void) => ReactNode;
  editable?: boolean;
  help?: ReactNode;
  title: string;
  /** How it reads while nobody is changing it. */
  view: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="panel grid min-w-0 content-start gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1">
        <h2 className="type-section-title">{title}</h2>
        {editable && !editing ? (
          <Button
            variant="outline"
            size="sm"
            className="sm:row-span-2"
            aria-label={`${action}: ${title}`}
            onClick={() => {
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
            {action}
          </Button>
        ) : null}
        {help ? (
          <p className="type-help col-span-full max-w-prose sm:col-span-1 sm:row-start-2">
            {help}
          </p>
        ) : null}
      </div>
      {editing
        ? children(() => {
            setEditing(false);
          })
        : view}
    </section>
  );
}

/** The foot of a form in an `EditPart`: save, or leave it as it was. */
export function EditActions({
  busy,
  disabled = false,
  error,
  onCancel,
  save = "Save changes",
}: {
  busy: boolean;
  disabled?: boolean;
  error?: CallError;
  onCancel: () => void;
  save?: string;
}) {
  return (
    <>
      <ChangeError error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || disabled}>
          {busy ? "Saving" : save}
        </Button>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </>
  );
}

/** Says a change was kept, where the form that made it has gone. */
export const saved = (what: string) => {
  toast.success(what);
};
