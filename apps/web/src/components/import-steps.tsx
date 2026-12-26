"use client";

import { Check, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { type DragEvent, type ReactNode, useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * What bringing in a sheet is made of, for products and for customers: how
 * far along it is, one place to put the file, and what it holds as figures.
 */

/** Where the person is: the steps before are done, this one is marked. */
export function Steps({ at, steps }: { at: number; steps: readonly string[] }) {
  return (
    <ol className="panel flex items-center gap-2 !py-3 sm:gap-3">
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === at ? "step" : undefined}
          className={cn(
            "flex min-w-0 items-center gap-2 text-sm sm:gap-3",
            index < steps.length - 1 && "flex-1",
            index === at ? "font-semibold" : "text-muted-foreground",
          )}
        >
          <span
            className={cn(
              "grid size-7 flex-none place-items-center rounded-full border text-xs font-semibold",
              index < at && "border-success bg-success-tint text-success",
              index === at &&
                "border-primary bg-primary text-primary-foreground",
            )}
          >
            {index < at ? (
              <Check aria-hidden className="size-4" />
            ) : (
              String(index + 1)
            )}
          </span>
          <span className={cn(index !== at && "max-sm:sr-only")}>{step}</span>
          {index < steps.length - 1 ? (
            <span aria-hidden className="h-px min-w-3 flex-1 bg-border" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** The one place the file goes: pressed, or dropped on. */
export function DropSheet({
  busy,
  limit,
  onFile,
  problem,
}: {
  /** The file is being read. */
  busy: boolean;
  limit: string;
  onFile: (file: File | undefined) => void;
  problem: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className="grid gap-3">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={(event: DragEvent) => {
          event.preventDefault();
          setOver(false);
          if (!busy) onFile(event.dataTransfer.files[0]);
        }}
        className={cn(
          "grid justify-items-center gap-3 rounded-control border-2 border-dashed border-border-strong px-4 py-10 text-center transition-surface",
          over && "border-primary bg-primary-tint",
        )}
      >
        <span className="grid size-14 place-items-center rounded-full bg-primary-tint text-primary-strong">
          {busy ? (
            <Loader2 aria-hidden className="size-6 motion-safe:animate-spin" />
          ) : (
            <FileSpreadsheet aria-hidden className="size-6" />
          )}
        </span>
        <div className="grid gap-1">
          <p role="status" className="type-body font-semibold">
            {busy ? "Checking your sheet" : "Drop your sheet here"}
          </p>
          <p className="type-help">{limit}</p>
        </div>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="Choose a CSV file"
          tabIndex={-1}
          onChange={(event) => {
            onFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <Button disabled={busy} onClick={() => input.current?.click()}>
          <Upload aria-hidden />
          Choose a file
        </Button>
      </div>
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

/** A file that has been read: its name, and what was found in it, as figures. */
export function SheetFigures({
  children,
  figures,
  name,
  note,
}: {
  children?: ReactNode;
  figures: readonly {
    label: string;
    tone?: "bad" | "good";
    value: number;
  }[];
  name: string;
  note: string;
}) {
  return (
    <section className="panel grid gap-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-control bg-muted">
          <FileSpreadsheet aria-hidden className="size-5" />
        </span>
        <div className="grid min-w-0">
          <h2 className="type-body font-semibold [overflow-wrap:anywhere]">
            {name}
          </h2>
          <p className="type-help">{note}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 @[44rem]/main:grid-cols-4">
        {figures.map(({ label, tone, value }) => (
          <div key={label} className="grid gap-0.5 rounded-control border p-3">
            <dt className="type-help">{label}</dt>
            <dd
              className={cn(
                "text-2xl font-semibold tabular-nums",
                value > 0 && tone === "good" && "text-success",
                value > 0 && tone === "bad" && "text-destructive",
              )}
            >
              {value.toLocaleString("en-GH")}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
