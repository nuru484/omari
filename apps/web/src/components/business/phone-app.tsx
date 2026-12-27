"use client";

import type { AppSettingsChange } from "@omari/core";
import { useId } from "react";

import { PageBody } from "@/components/page-skeletons";
import { ChangeError, ListState } from "@/components/business/shared";
import { saved } from "@/components/edit-part";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  useAppSettingsQuery,
  useSaveAppSettingsMutation,
} from "@/redux/business-api";

/** One thing to show or hide, with what it means. */
function Shown({
  about,
  busy,
  label,
  onChange,
  on,
}: {
  about: string;
  busy: boolean;
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="panel flex items-start justify-between gap-4">
      <div className="grid min-w-0 gap-1">
        <Label htmlFor={id} className="type-section-title">
          {label}
        </Label>
        <p id={`${id}-help`} className="type-help">
          {about}
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-help`}
        checked={on}
        disabled={busy}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** What the owner lets Omari show, here and on everyone's phones. */
export function PhoneApp({ businessId }: { businessId: string }) {
  const settings = useAppSettingsQuery(businessId);
  const [save, saving] = useSaveAppSettingsMutation();
  const change = (next: AppSettingsChange, done: string) => {
    void save({ businessId, settings: next }).then((result) => {
      if (!result.error) saved(done);
    });
  };
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Features</h1>
      <ListState
        error={settings.error}
        loading={settings.isLoading}
        onRetry={() => void settings.refetch()}
        skeleton={<PageBody of="phone-app" />}
      />
      <ChangeError error={saving.error} />
      {settings.data ? (
        <>
          <Shown
            label="I make things to order"
            about="For food and other things made when they are sold. Each has a recipe, and selling one takes its ingredients from your stock. Off, recipes are hidden. Nothing is deleted."
            on={settings.data.madeToOrder}
            busy={saving.isLoading}
            onChange={(madeToOrder) => {
              change(
                { madeToOrder },
                madeToOrder ? "Recipes are shown" : "Recipes are hidden",
              );
            }}
          />
          <Shown
            label="Stock work in the app"
            about="Shows receiving, adjusting, transfers, stocktakes and expiry on the phone. Off, the phone only lists what is left. You can always do all of it here."
            on={settings.data.stockTools}
            busy={saving.isLoading}
            onChange={(stockTools) => {
              change(
                { stockTools },
                stockTools
                  ? "Stock work shows on every phone"
                  : "Stock work is off the phones",
              );
            }}
          />
        </>
      ) : null}
    </section>
  );
}
