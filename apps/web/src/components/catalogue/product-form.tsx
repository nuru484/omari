"use client";

import { PageBody } from "@/components/page-skeletons";
import { PictureField } from "@/components/picture-field";
import {
  draftOf,
  emptyDraft,
  type MembershipView,
  newUnit,
  newVariant,
  PRODUCT_KINDS,
  type ProductDraft,
  type ProductFormProblems as Problems,
  type ProductView,
  readDraft,
  type UnitDraft,
  unitExample,
  type VariantDraft,
} from "@omari/core";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useId, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ChangeError,
  errorCode,
  ListState,
} from "@/components/business/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  useCategoriesQuery,
  useProductQuery,
  useRemoveProductImageMutation,
  useSaveProductMutation,
  useSetProductImageMutation,
} from "@/redux/catalogue-api";

import { KIND_WORDS, Thumb } from "./shared";
import { SelectField } from "@/components/ui/select-field";

const KIND_MEANS = {
  RECIPE:
    "Made when it is sold, like a plate of food. Each sale uses up the ingredients in its recipe.",
  STOCKED: "Omari counts how many you have.",
  UNTRACKED: "A service, or something you sell without counting it.",
} as const;

/** A text field with its label and, when the form was checked, its problem. */
function Typed({
  hint,
  label,
  onChange,
  problem,
  value,
  ...input
}: {
  hint?: string;
  label: string;
  onChange: (value: string) => void;
  problem: string | undefined;
  value: string;
} & Omit<React.ComponentProps<typeof Input>, "onChange" | "value">) {
  const id = useId();
  return (
    <Field className="min-w-0" {...(problem ? { "data-invalid": true } : {})}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        autoComplete="off"
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        {...input}
      />
      {problem ? (
        <FieldError>{problem}</FieldError>
      ) : hint ? (
        <FieldDescription>{hint}</FieldDescription>
      ) : null}
    </Field>
  );
}

/** UI-SPEC 4.2 item 67, "Sold as": one way a variant is sold. */
function Unit({
  at,
  baseUnit,
  onChange,
  onRemove,
  problems,
  unit,
}: {
  at: string;
  baseUnit: string;
  onChange: (unit: UnitDraft) => void;
  onRemove: (() => void) | null;
  problems: Problems;
  unit: UnitDraft;
}) {
  const set = (change: Partial<UnitDraft>) => {
    onChange({ ...unit, ...change });
  };
  // "1 carton = 24 piece", once both the name and the count read.
  const example =
    unit.name.trim() && /^\d+(\.\d{1,3})?$/.test(unit.holds.trim())
      ? unitExample(
          {
            factor: String(Math.round(Number(unit.holds) * 1000)),
            name: unit.name.trim(),
          },
          baseUnit.trim() || "piece",
        )
      : null;
  return (
    <li className="list-line grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Typed
          label="Sold as"
          placeholder="Carton"
          value={unit.name}
          maxLength={30}
          problem={problems[`${at}.name`]}
          onChange={(name) => {
            set({ name });
          }}
        />
        <Typed
          label={`Holds how many ${baseUnit.trim() || "piece"}`}
          placeholder="24"
          value={unit.holds}
          inputMode="decimal"
          maxLength={12}
          problem={problems[`${at}.holds`]}
          onChange={(holds) => {
            set({ holds });
          }}
        />
        <Typed
          label="Price (GHS)"
          placeholder="45.00"
          value={unit.price}
          inputMode="decimal"
          maxLength={14}
          problem={problems[`${at}.price`]}
          onChange={(price) => {
            set({ price });
          }}
        />
        <Typed
          label="Barcode, if it has one"
          placeholder="6001234567890"
          value={unit.barcode}
          maxLength={32}
          spellCheck={false}
          problem={problems[`${at}.barcode`]}
          onChange={(barcode) => {
            set({ barcode });
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-help [overflow-wrap:anywhere]">{example ?? ""}</p>
        {onRemove ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            Remove this unit
          </Button>
        ) : null}
      </div>
    </li>
  );
}

const UNITS = ["piece", "pack", "bottle", "sachet", "kg", "litre", "yard"];
/** No unit is called this: it is longer than one may be. */
const OTHER = "another unit, typed by hand";

/**
 * What one of a thing is on the shelf, which stock is kept in. A list to
 * choose from, and a box for a shop that counts in something else.
 */
function CountedIn({
  onChange,
  problem,
  value,
}: {
  onChange: (value: string) => void;
  problem: string | undefined;
  value: string;
}) {
  const id = useId();
  const [typing, setTyping] = useState(value !== "" && !UNITS.includes(value));
  return (
    <div className="grid min-w-0 content-start gap-3">
      <Field className="min-w-0">
        <FieldLabel htmlFor={id}>Stock is counted in</FieldLabel>
        <SelectField
          id={id}
          value={typing ? OTHER : value}
          onChange={(next) => {
            setTyping(next === OTHER);
            onChange(next === OTHER ? "" : next);
          }}
        >
          {value === "" && !typing ? (
            <option value="">Choose one</option>
          ) : null}
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {unit}
            </option>
          ))}
          <option value={OTHER}>Something else</option>
        </SelectField>
        {typing ? null : problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <FieldDescription>
            The smallest one you count or sell. A carton of 24 is added below.
          </FieldDescription>
        )}
      </Field>
      {typing ? (
        <Typed
          label="What do you count it in?"
          placeholder="tin"
          hint="One of it, such as tin, bag or tray."
          value={value}
          maxLength={20}
          problem={problem}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

function Variant({
  at,
  named,
  onChange,
  onRemove,
  problems,
  variant,
}: {
  at: string;
  /** Whether the product has several variants, so each needs a name. */
  named: boolean;
  onChange: (variant: VariantDraft) => void;
  onRemove: (() => void) | null;
  problems: Problems;
  variant: VariantDraft;
}) {
  const set = (change: Partial<VariantDraft>) => {
    onChange({ ...variant, ...change });
  };
  return (
    <li className="list-line grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {named ? (
          <Typed
            label="Variant"
            placeholder="500 g"
            hint="Such as Small, 500 ml, or Red."
            value={variant.name}
            maxLength={80}
            problem={problems[`${at}.name`]}
            onChange={(name) => {
              set({ name });
            }}
          />
        ) : null}
        <CountedIn
          value={variant.baseUnit}
          problem={problems[`${at}.baseUnit`]}
          onChange={(baseUnit) => {
            set({ baseUnit });
          }}
        />
      </div>
      <ul className="grid gap-3">
        {variant.units.map((unit, u) => (
          <Unit
            key={unit.key}
            at={`${at}.u${String(u)}`}
            baseUnit={variant.baseUnit}
            unit={unit}
            problems={problems}
            onChange={(changed) => {
              set({
                units: variant.units.map((held) =>
                  held.key === unit.key ? changed : held,
                ),
              });
            }}
            onRemove={
              variant.units.length > 1
                ? () => {
                    set({
                      units: variant.units.filter(
                        (held) => held.key !== unit.key,
                      ),
                    });
                  }
                : null
            }
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={variant.units.length >= 10}
          onClick={() => {
            set({
              units: [...variant.units, { ...newUnit(), holds: "", name: "" }],
            });
          }}
        >
          Add another way it is sold
        </Button>
        {onRemove ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            Remove this variant
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function Form({
  me,
  product,
}: {
  me: MembershipView;
  product: null | ProductView;
}) {
  const id = useId();
  const router = useRouter();
  const { businessId } = me;
  const base = `/app/b/${businessId}/products`;
  const categories = useCategoriesQuery(businessId);
  const [save, state] = useSaveProductMutation();
  const [setImage, sending] = useSetProductImageMutation();
  const [removeImage] = useRemoveProductImageMutation();
  // A new product has nowhere to keep a photo yet: it waits for the save.
  const [photo, setPhoto] = useState<{ file: File; url: string }>();
  useEffect(
    () =>
      photo
        ? () => {
            URL.revokeObjectURL(photo.url);
          }
        : undefined,
    [photo],
  );
  const [draft, setDraft] = useState<ProductDraft>(() =>
    product ? draftOf(product) : emptyDraft(),
  );
  // Once the form has been sent, it is checked as it is typed, so a
  // problem goes as soon as it is put right.
  const [checked, setChecked] = useState(false);
  const read = readDraft(draft);
  const problems: Problems = checked && !read.ok ? read.problems : {};
  const set = (change: Partial<ProductDraft>) => {
    setDraft((now) => ({ ...now, ...change }));
  };
  const several = draft.variants.length > 1;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (!read.ok) return;
    void save({
      businessId,
      product: read.body,
      ...(product ? { productId: product.id, version: product.version } : {}),
    }).then(async (result) => {
      if (!result.data) return;
      const { id: productId } = result.data;
      if (photo) {
        const sent = await setImage({
          businessId,
          file: photo.file,
          productId,
        });
        if (sent.error)
          toast.error("The product is saved, but its photo did not go", {
            description: "Add the photo again from the product's page.",
          });
      }
      router.push(`${base}/${productId}`);
    });
  };
  const count = Object.keys(problems).length;
  const stale = errorCode(state.error) === "CONFLICT" && product !== null;
  // The API names the product that already carries the barcode.
  const holder =
    errorCode(state.error) === "BARCODE_TAKEN"
      ? (
          state.error as {
            data?: { details?: { barcode?: string; product?: string } };
          }
        ).data?.details
      : undefined;

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <h1 className="type-page-title [overflow-wrap:anywhere]">
        {product ? `Change ${product.name}` : "Add a product"}
      </h1>
      {count > 0 ? (
        <Alert variant="destructive">
          <AlertDescription>
            {problems.form ??
              `${String(count)} ${count === 1 ? "thing needs" : "things need"} your attention below.`}
          </AlertDescription>
        </Alert>
      ) : null}
      {stale ? (
        <Alert variant="destructive">
          <AlertDescription>
            Someone else changed this product while you were editing, or a
            barcode or unit name is already used. Open the product again to see
            it as it is now.
          </AlertDescription>
        </Alert>
      ) : holder?.product ? (
        <Alert variant="destructive">
          <AlertDescription>
            The barcode {holder.barcode} is already on {holder.product}. A
            barcode belongs to one product.
          </AlertDescription>
        </Alert>
      ) : (
        <ChangeError error={state.error} />
      )}

      <PictureField
        noun="photo"
        quiet={!product}
        has={product ? product.imageUrl !== null : photo !== undefined}
        src={
          photo?.url ??
          (product?.imageUrl ? `/api/v1${product.imageUrl}` : null)
        }
        help="Shown on the counter, here and on the phone."
        removeAsk="The product shows its initials in its place."
        onSend={async (file) => {
          if (product)
            return (await setImage({ businessId, file, productId: product.id }))
              .error;
          setPhoto({ file, url: URL.createObjectURL(file) });
          return undefined;
        }}
        onRemove={async () => {
          if (product)
            return (await removeImage({ businessId, productId: product.id }))
              .error;
          setPhoto(undefined);
          return undefined;
        }}
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a file on this device
          <img
            src={photo.url}
            alt=""
            className="size-24 rounded-control object-cover"
          />
        ) : (
          <Thumb
            imageUrl={product?.imageUrl ?? null}
            name={draft.name}
            className="size-24 text-2xl"
          />
        )}
      </PictureField>

      <section className="grid gap-4 sm:grid-cols-2">
        <Typed
          label="Name"
          placeholder="Milo 400g"
          value={draft.name}
          maxLength={120}
          problem={problems.name}
          onChange={(name) => {
            set({ name });
          }}
        />
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
          <SelectField
            id={`${id}-category`}
            value={draft.categoryId}
            onChange={(next) => {
              set({ categoryId: next });
            }}
          >
            <option value="">No category</option>
            {(categories.data ?? []).map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </SelectField>
        </Field>
      </section>

      <fieldset className="grid gap-2">
        <legend className="type-field-label mb-2">How it is kept</legend>
        <RadioGroup
          value={draft.kind}
          onValueChange={(kind) => {
            set({ kind: kind as ProductDraft["kind"] });
          }}
        >
          {PRODUCT_KINDS.filter(
            // Offered to a shop that makes things to order, or kept where it is one.
            (kind) =>
              kind !== "RECIPE" ||
              draft.kind === "RECIPE" ||
              me.madeToOrder === true,
          ).map((kind) => (
            <div key={kind} className="flex items-start gap-2">
              <RadioGroupItem
                id={`${id}-${kind}`}
                value={kind}
                className="mt-0.5"
              />
              <Label htmlFor={`${id}-${kind}`} className="grid min-w-0 gap-0.5">
                <span>{KIND_WORDS[kind]}</span>
                <span className="type-help font-normal">
                  {KIND_MEANS[kind]}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>

      <section className="grid gap-3">
        <div className="grid gap-1">
          <h2 className="type-section-title">
            {several ? "Variants and how each is sold" : "How it is sold"}
          </h2>
          <p className="type-help max-w-prose">
            Each way it is sold has its own price and can have its own barcode:
            a piece and a carton of the same thing both scan.
          </p>
        </div>
        <ul className="grid gap-4">
          {draft.variants.map((variant, v) => (
            <Variant
              key={variant.key}
              at={`v${String(v)}`}
              named={several}
              variant={variant}
              problems={problems}
              onChange={(changed) => {
                set({
                  variants: draft.variants.map((held) =>
                    held.key === variant.key ? changed : held,
                  ),
                });
              }}
              onRemove={
                several
                  ? () => {
                      set({
                        variants: draft.variants.filter(
                          (held) => held.key !== variant.key,
                        ),
                      });
                    }
                  : null
              }
            />
          ))}
        </ul>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={draft.variants.length >= 50}
            onClick={() => {
              set({ variants: [...draft.variants, newVariant()] });
            }}
          >
            {several
              ? "Add another variant"
              : "It comes in sizes or colours: add a variant"}
          </Button>
        </div>
      </section>

      {draft.kind === "STOCKED" ? (
        <details className="rounded-control border p-3">
          <summary className="type-control cursor-pointer font-semibold">
            More options
          </summary>
          <div className="mt-3 flex items-start gap-2">
            <Checkbox
              id={`${id}-batches`}
              className="mt-0.5"
              checked={draft.tracksBatches}
              onCheckedChange={(tracksBatches) => {
                set({ tracksBatches });
              }}
            />
            <Label htmlFor={`${id}-batches`} className="grid min-w-0 gap-0.5">
              <span>Keep batches and expiry dates</span>
              <span className="type-help font-normal">
                For medicines and food that expire. Leave it off for anything
                else.
              </span>
            </Label>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={state.isLoading || sending.isLoading}>
          {state.isLoading || sending.isLoading
            ? "Saving"
            : product
              ? "Save changes"
              : "Add product"}
        </Button>
        <ButtonLink
          variant="outline"
          href={product ? `${base}/${product.id}` : base}
        >
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}

/** UI-SPEC 4.2 item 79: a new product. */
export function NewProduct({ me }: { me: MembershipView }) {
  return <Form me={me} product={null} />;
}

/** UI-SPEC 4.2 item 79: a product's form, started from what is saved. */
export function EditProduct({
  me,
  productId,
}: {
  me: MembershipView;
  productId: string;
}) {
  const found = useProductQuery({ businessId: me.businessId, productId });
  return found.data ? (
    // Keyed by version: a product saved elsewhere starts the form afresh.
    <Form key={found.data.version} me={me} product={found.data} />
  ) : (
    <ListState
      error={found.error}
      loading={found.isLoading}
      onRetry={() => void found.refetch()}
      skeleton={<PageBody of="products/:id/edit" />}
    />
  );
}
