"use client";

import {
  type BrandingView,
  localPhone,
  type MembershipView,
  zBranding,
  zPhone,
} from "@omari/core";
import { ImageUp } from "lucide-react";
import { type SubmitEvent, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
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

import { BusinessLogo, ChangeError, ConfirmButton } from "./shared";

const NONE: BrandingView = { contactPhone: null, logoUrl: null, tagline: null };

/**
 * What makes a business's receipts its own: a logo, the number customers
 * call and a few words. Its name is changed by Omari, since that is what
 * was verified.
 */
export function Branding({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId, name } = me;
  const brand = me.brand ?? NONE;
  const picked = useRef<HTMLInputElement>(null);
  const [setLogo, setting] = useSetLogoMutation();
  const [removeLogo] = useRemoveLogoMutation();
  const [save, saving] = useSaveBrandingMutation();
  const [phone, setPhone] = useState(
    brand.contactPhone ? localPhone(brand.contactPhone) : "",
  );
  const [tagline, setTagline] = useState(brand.tagline ?? "");
  const [problems, setProblems] = useState<{
    phone?: string;
    tagline?: string;
  }>({});
  const [saved, setSaved] = useState(false);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = {
      contactPhone: phone.trim() || null,
      tagline: tagline.trim() || null,
    };
    const read = zBranding.safeParse(typed);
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
      setSaved(!result.error);
    });
  };
  const called = zPhone.safeParse(phone);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <h1 className="sr-only">Branding</h1>
      <div className="grid gap-5">
        <section className="grid gap-4 rounded-control border bg-card p-5">
          <h2 className="type-section-title">Logo</h2>
          <div className="flex flex-wrap items-center gap-5">
            <BusinessLogo
              brand={brand}
              name={name}
              className="size-24 text-3xl"
            />
            <div className="grid gap-2">
              <div className="flex flex-wrap gap-2">
                <input
                  ref={picked}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Logo file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void setLogo({ businessId, file });
                  }}
                />
                <Button
                  variant="outline"
                  disabled={setting.isLoading}
                  onClick={() => picked.current?.click()}
                >
                  <ImageUp aria-hidden />
                  {setting.isLoading
                    ? "Sending"
                    : brand.logoUrl
                      ? "Change the logo"
                      : "Add your logo"}
                </Button>
                {brand.logoUrl ? (
                  <ConfirmButton
                    variant="ghost"
                    title="Remove your logo?"
                    ask="Receipts go back to showing only your business's name."
                    confirmLabel="Remove the logo"
                    onConfirm={async () => (await removeLogo(businessId)).error}
                  >
                    Remove
                  </ConfirmButton>
                ) : null}
              </div>
              <p className="type-help">PNG or JPG, up to 5 MB.</p>
            </div>
          </div>
          <ChangeError error={setting.error} />
        </section>

        <form
          onSubmit={submit}
          noValidate
          className="grid gap-5 rounded-control border bg-card p-5"
        >
          <h2 className="type-section-title">On your receipts</h2>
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
              className="sm:max-w-xs"
              aria-invalid={problems.phone ? true : undefined}
              onChange={(event) => {
                setPhone(event.target.value);
                setSaved(false);
              }}
            />
            {problems.phone ? <FieldError>{problems.phone}</FieldError> : null}
          </Field>
          <Field {...(problems.tagline ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-tagline`}>
              A few words about you
            </FieldLabel>
            <Input
              id={`${id}-tagline`}
              value={tagline}
              maxLength={80}
              placeholder="Fresh groceries every day"
              autoComplete="off"
              aria-invalid={problems.tagline ? true : undefined}
              onChange={(event) => {
                setTagline(event.target.value);
                setSaved(false);
              }}
            />
            {problems.tagline ? (
              <FieldError>{problems.tagline}</FieldError>
            ) : (
              <FieldDescription>Shown under your name.</FieldDescription>
            )}
          </Field>
          <ChangeError error={saving.error} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={saving.isLoading}>
              {saving.isLoading ? "Saving" : "Save"}
            </Button>
            {saved ? (
              <p role="status" className="type-body text-success">
                Saved.
              </p>
            ) : null}
          </div>
        </form>
      </div>

      <section className="grid gap-3" aria-label="How a receipt looks">
        <p className="type-help">How a receipt looks</p>
        <div className="grid gap-4 rounded-control border bg-white p-5 text-[#1a1a1a] shadow-(--shadow-raised)">
          <div className="flex items-start gap-3 border-b-2 border-[#f0a30a] pb-4">
            {brand.logoUrl ? (
              <BusinessLogo brand={brand} name={name} className="size-12" />
            ) : null}
            <div className="grid min-w-0 gap-0.5">
              <p className="text-lg leading-tight font-bold [overflow-wrap:anywhere]">
                {name}
              </p>
              {tagline.trim() ? (
                <p className="text-sm text-[#5c5850] [overflow-wrap:anywhere]">
                  {tagline.trim()}
                </p>
              ) : null}
              {called.success ? (
                <p className="text-sm text-[#5c5850]">
                  {localPhone(called.data)}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex justify-between text-sm">
            <span>2 x Milo 400g</span>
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
