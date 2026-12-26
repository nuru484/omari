"use client";

import type { MembershipView, ReceiptSettings } from "@omari/core";

import { type SubmitEvent, useId, useState } from "react";

import { FactList } from "@/components/business/detail";
import { ListState } from "@/components/business/shared";
import { EditActions, EditPart, saved } from "@/components/edit-part";
import { FactsSkeleton, Loading } from "@/components/skeletons";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  useReceiptSettingsQuery,
  useSaveReceiptSettingsMutation,
} from "@/redux/messages-api";

function ReceiptForm({
  businessId,
  onDone,
  settings,
}: {
  businessId: string;
  onDone: () => void;
  settings: ReceiptSettings;
}) {
  const id = useId();
  const [save, state] = useSaveReceiptSettingsMutation();
  const [sms, setSms] = useState(settings.sms);
  const [footer, setFooter] = useState(settings.footer ?? "");
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save({ businessId, footer: footer.trim() || null, sms }).then(
      (result) => {
        if (result.error) return;
        saved("Your receipts are updated");
        onDone();
      },
    );
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-sms`}
          className="mt-0.5"
          checked={sms}
          onCheckedChange={setSms}
        />
        <Label htmlFor={`${id}-sms`} className="min-w-0">
          Text customers their receipt
        </Label>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-footer`}>
          A line at the foot of every receipt
        </FieldLabel>
        <Textarea
          placeholder="Thank you for shopping with us"
          id={`${id}-footer`}
          value={footer}
          rows={2}
          maxLength={160}
          aria-describedby={`${id}-footer-help`}
          onChange={(event) => {
            setFooter(event.target.value);
          }}
        />
        <FieldDescription id={`${id}-footer-help`}>
          Such as your returns rule or a thank you. Leave it empty for none.
        </FieldDescription>
      </Field>
      <EditActions
        busy={state.isLoading}
        error={state.error}
        onCancel={onDone}
      />
    </form>
  );
}

/**
 * Receipts by SMS (design 7.19, UI-SPEC item 217): on or off, and the
 * line at the foot of each receipt. The owner's to change.
 */
export function ReceiptTexts({ me }: { me: MembershipView }) {
  const found = useReceiptSettingsQuery(me.businessId);
  const settings = found.data;
  return (
    <EditPart
      title="Texting receipts"
      help="A sale to a customer whose number you have texts them the link to their receipt, for one text. With none left the sale still goes through."
      editable={settings !== undefined}
      view={
        settings ? (
          <FactList
            rows={[
              ["Text customers their receipt", settings.sms ? "On" : "Off"],
              ["Line at the foot", settings.footer ?? "None"],
            ]}
          />
        ) : (
          <ListState
            error={found.error}
            loading={found.isLoading}
            onRetry={() => void found.refetch()}
            skeleton={
              <Loading>
                <FactsSkeleton rows={2} />
              </Loading>
            }
          />
        )
      }
    >
      {(done) =>
        settings ? (
          <ReceiptForm
            businessId={me.businessId}
            settings={settings}
            onDone={done}
          />
        ) : null
      }
    </EditPart>
  );
}
