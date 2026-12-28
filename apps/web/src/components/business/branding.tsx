"use client";

import {
  type BrandingView,
  localPhone,
  type MembershipView,
  zBranding,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { EditActions, EditPart, saved } from "@/components/edit-part";
import { ReceiptTexts } from "@/components/messages/receipts";
import { PictureField } from "@/components/picture-field";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useRemoveLogoMutation,
  useSaveBrandingMutation,
  useSetLogoMutation,
} from "@/redux/business-api";

import { FactList } from "./detail";
import { BusinessLogo } from "./shared";

const NONE: BrandingView = { contactPhone: null, logoUrl: null, tagline: null };

/** The number customers call and the line under the name. */
function DetailsForm({
  brand,
  businessId,
  onDone,
}: {
  brand: BrandingView;
  businessId: string;
  onDone: () => void;
}) {
  const id = useId();
  const [save, saving] = useSaveBrandingMutation();
  const [phone, setPhone] = useState(
    brand.contactPhone ? localPhone(brand.contactPhone) : "",
  );
  const [tagline, setTagline] = useState(brand.tagline ?? "");
  const [problems, setProblems] = useState<{
    phone?: string;
    tagline?: string;
  }>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const read = zBranding.safeParse({
      contactPhone: phone.trim() || null,
      tagline: tagline.trim() || null,
    });
    if (!read.success) {
      const about = (field: string) =>
        read.error.issues.some((issue) => issue.path[0] === field);
      setProblems({
        ...(about("contactPhone")
          ? { phone: "Enter a Ghana number, such as 024 123 4567." }
          : {}),
        ...(about("tagline") ? { tagline: "Use at least two letters." } : {}),
      });
      return;
    }
    setProblems({});
    void save({ businessId, ...read.data }).then((result) => {
      if (result.error) return;
      saved("Your receipts are updated");
      onDone();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <Field {...(problems.phone ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-phone`}>
          Number customers can call
        </FieldLabel>
        <Input
          id={`${id}-phone`}
          type="tel"
          value={phone}
          maxLength={20}
          placeholder="024 123 4567"
          autoComplete="off"
          aria-invalid={problems.phone ? true : undefined}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
        {problems.phone ? <FieldError>{problems.phone}</FieldError> : null}
      </Field>
      <Field {...(problems.tagline ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-tagline`}>A few words about you</FieldLabel>
        <Input
          id={`${id}-tagline`}
          value={tagline}
          maxLength={80}
          placeholder="Fresh groceries every day"
          autoComplete="off"
          aria-invalid={problems.tagline ? true : undefined}
          onChange={(event) => {
            setTagline(event.target.value);
          }}
        />
        {problems.tagline ? (
          <FieldError>{problems.tagline}</FieldError>
        ) : (
          <FieldDescription>Shown under your name.</FieldDescription>
        )}
      </Field>
      <EditActions
        busy={saving.isLoading}
        error={saving.error}
        onCancel={onDone}
      />
    </form>
  );
}

/**
 * What makes a business's receipts its own: a logo, the number customers
 * call and a few words. Its name is changed by Omari, since that is what
 * was verified.
 */
export function Branding({ me }: { me: MembershipView }) {
  const { businessId, name } = me;
  const brand = me.brand ?? NONE;
  const [setLogo] = useSetLogoMutation();
  const [removeLogo] = useRemoveLogoMutation();
  return (
    <div className="grid items-start gap-4 @[52rem]/main:grid-cols-[minmax(0,1fr)_20rem]">
      <h1 className="sr-only">Branding and receipts</h1>
      <div className="grid gap-4">
        <section className="panel grid gap-4">
          <div className="grid gap-1">
            <h2 className="type-section-title">Logo</h2>
            <p className="type-help">
              Shown on your receipts, your shop&apos;s payment page and here.
            </p>
          </div>
          <PictureField
            keep="png"
            noun="logo"
            has={Boolean(brand.logoUrl)}
            src={brand.logoUrl ? `/api/v1${brand.logoUrl}` : null}
            help="A PNG with a clear background looks best."
            removeAsk="Receipts go back to showing only your business's name."
            onSend={async (file) => (await setLogo({ businessId, file })).error}
            onRemove={async () => (await removeLogo(businessId)).error}
          >
            <BusinessLogo
              brand={brand}
              name={name}
              className="size-24 border bg-white text-3xl"
            />
          </PictureField>
        </section>
        <EditPart
          title="On your receipts"
          view={
            <FactList
              rows={[
                ["Business name", name],
                [
                  "Number customers can call",
                  brand.contactPhone
                    ? localPhone(brand.contactPhone)
                    : "Not added",
                ],
                ["A few words about you", brand.tagline ?? "Not added"],
              ]}
            />
          }
        >
          {(done) => (
            <DetailsForm brand={brand} businessId={businessId} onDone={done} />
          )}
        </EditPart>
        {me.status === "APPROVED" ? <ReceiptTexts me={me} /> : null}
      </div>

      <section className="grid gap-3" aria-label="How a receipt looks">
        <p className="type-help">How a receipt looks</p>
        <div className="grid gap-4 rounded-control border bg-white p-5 text-[#1a1a1a] shadow-(--shadow-raised)">
          <div className="flex items-start justify-between gap-3 border-b-2 border-[#f0a30a] pb-4">
            <div className="grid min-w-0 gap-0.5">
              {brand.logoUrl ? (
                <BusinessLogo
                  brand={brand}
                  name={name}
                  className="mb-2 size-12"
                />
              ) : null}
              <p className="text-lg leading-tight font-bold [overflow-wrap:anywhere]">
                {name}
              </p>
              {brand.tagline ? (
                <p className="text-sm text-[#5c5850] [overflow-wrap:anywhere]">
                  {brand.tagline}
                </p>
              ) : null}
              {brand.contactPhone ? (
                <p className="text-sm text-[#5c5850]">
                  {localPhone(brand.contactPhone)}
                </p>
              ) : null}
            </div>
            <p className="font-bold">Receipt</p>
          </div>
          <div className="flex justify-between text-sm">
            <span>
              Milo 400g
              <span className="block text-xs text-[#5c5850]">2 bought</span>
            </span>
            <span>GHS 92.00</span>
          </div>
          <div className="flex justify-between border-t pt-3 text-lg font-bold">
            <span>Total</span>
            <span>GHS 92.00</span>
          </div>
        </div>
      </section>
    </div>
  );
}
