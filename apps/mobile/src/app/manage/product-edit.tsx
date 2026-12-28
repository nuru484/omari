import {
  type CategoryView,
  draftOf,
  emptyDraft,
  newUnit,
  newVariant,
  type ProductDraft,
  type ProductFormProblems,
  type ProductView,
  readDraft,
  type UnitDraft,
  unitExample,
  type VariantDraft,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureCode, failureText } from "../../lib/auth-form";
import { placeBarcode, scannedBarcode } from "../../lib/catalogue";
import { catalogue } from "../../lib/runtime";
import { Agree, Choice } from "../../ui/apply";
import {
  Banner,
  Button,
  Field,
  Pills,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { Text } from "../../ui/text";
import { color, font } from "../../ui/theme";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

/**
 * UI-SPEC 4.2 items 65 to 67: add or change a product: its name, how it is
 * kept, its variants and what each is sold as. The form is the same one the
 * web uses, checked by the same rules.
 */
export default function ProductEdit() {
  const { barcode, id: productId } = useLocalSearchParams<{
    barcode?: string;
    id?: string;
  }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    async () => ({
      categories: await catalogue.categories(id),
      product: productId ? await catalogue.product(id, productId) : null,
    }),
    `${id}|${productId ?? ""}`,
  );
  if (!data)
    return (
      <Screen
        title={productId ? "Change product" : "Add a product"}
        onBack={() => {
          router.back();
        }}
      >
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading kind="form" label="Opening" />
        )}
      </Screen>
    );
  return (
    <Editor
      businessId={id}
      madeToOrder={business?.madeToOrder ?? false}
      categories={data.categories}
      saved={data.product}
      scanned={barcode ? scannedBarcode(barcode) : null}
    />
  );
}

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
  problems: ProductFormProblems;
  unit: UnitDraft;
}) {
  const counted = baseUnit.trim() || "piece";
  const example =
    unit.name.trim() && /^\d+(\.\d{1,3})?$/.test(unit.holds.trim())
      ? unitExample(
          {
            factor: String(Math.round(Number(unit.holds) * 1000)),
            name: unit.name.trim(),
          },
          counted,
        )
      : null;
  return (
    <>
      <Field
        placeholder="carton"
        label="Sold as"
        value={unit.name}
        onChangeText={(name) => {
          onChange({ ...unit, name });
        }}
        error={problems[`${at}.name`]}
        autoCapitalize="none"
        maxLength={30}
      />
      <Field
        placeholder="24"
        label={`Holds how many ${counted}`}
        value={unit.holds}
        onChangeText={(holds) => {
          onChange({ ...unit, holds });
        }}
        error={problems[`${at}.holds`]}
        {...(example ? { help: example } : {})}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Field
        placeholder="45.00"
        label="Price (GHS)"
        value={unit.price}
        onChangeText={(price) => {
          onChange({ ...unit, price });
        }}
        error={problems[`${at}.price`]}
        keyboardType="decimal-pad"
        maxLength={14}
      />
      <Field
        placeholder="6001234567890"
        label="Barcode, if it has one"
        value={unit.barcode}
        onChangeText={(barcode) => {
          onChange({ ...unit, barcode });
        }}
        error={problems[`${at}.barcode`]}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={32}
      />
      {onRemove ? (
        <Button label="Remove this unit" tone="text" onPress={onRemove} />
      ) : null}
    </>
  );
}

/** A product's form as it opens, with a scanned barcode put where it fits. */
function opening(saved: null | ProductView, scanned: null | string) {
  const draft = saved ? draftOf(saved) : emptyDraft();
  const placed = scanned === null || placeBarcode(draft, scanned);
  return { draft, placed };
}

function Editor({
  businessId,
  madeToOrder,
  categories,
  saved,
  scanned,
}: {
  businessId: string;
  madeToOrder: boolean;
  categories: CategoryView[];
  saved: null | ProductView;
  /** A barcode just scanned for this product. */
  scanned: null | string;
}) {
  const [start] = useState(() => opening(saved, scanned));
  const [draft, setDraft] = useState<ProductDraft>(start.draft);
  // Once sent, the form is checked as it is typed, so a problem goes as
  // soon as it is put right.
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const read = readDraft(draft);
  const problems: ProductFormProblems =
    checked && !read.ok ? read.problems : {};
  const several = draft.variants.length > 1;
  const set = (change: Partial<ProductDraft>) => {
    setDraft((now) => ({ ...now, ...change }));
  };
  const setVariant = (key: string, change: Partial<VariantDraft>) => {
    set({
      variants: draft.variants.map((held) =>
        held.key === key ? { ...held, ...change } : held,
      ),
    });
  };

  const save = () => {
    setChecked(true);
    if (!read.ok) return;
    setBusy(true);
    setFailure(undefined);
    catalogue
      .save(businessId, read.body, saved ?? undefined)
      .then(
        () => {
          toast(saved ? "Product saved." : "Product added.");
          router.back();
        },
        (error: unknown) => {
          setFailure(
            failureCode(error) === "CONFLICT" && saved
              ? "Someone else changed this product while you were editing. Go back and open it again."
              : failureText(error),
          );
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const count = Object.keys(problems).length;

  return (
    <Screen
      title={saved ? "Change product" : "Add a product"}
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label={saved ? "Save changes" : "Add product"}
          busy={busy}
          onPress={save}
        />
      }
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {scanned ? (
        <Banner
          tone="info"
          text={
            start.placed
              ? `The barcode ${scanned} is filled in below. Check the rest and save.`
              : `Every way this is sold already has a barcode. Type ${scanned} over the one it replaces.`
          }
        />
      ) : null}
      {count > 0 ? (
        <Banner
          tone="danger"
          text={
            problems.form ??
            `${String(count)} ${count === 1 ? "thing needs" : "things need"} your attention below.`
          }
        />
      ) : null}
      <Field
        placeholder="Milo 400g"
        label="Name"
        value={draft.name}
        onChangeText={(name) => {
          set({ name });
        }}
        error={problems.name}
        autoCapitalize="words"
        maxLength={120}
      />
      <Choice
        label="How it is kept"
        options={[
          { label: "Counted in stock", value: "STOCKED" },
          {
            label: "Not counted: a service, or sold without counting",
            value: "UNTRACKED",
          },
          ...(madeToOrder || draft.kind === "RECIPE"
            ? [
                {
                  label:
                    "Made to order: each sale uses up its recipe's ingredients",
                  value: "RECIPE" as const,
                },
              ]
            : []),
        ]}
        value={draft.kind}
        onChange={(kind) => {
          set({ kind });
        }}
      />
      {categories.length > 0 ? (
        <Choice
          label="Category"
          options={[
            { label: "No category", value: "" },
            ...categories.map((category) => ({
              label: category.name,
              value: category.id,
            })),
          ]}
          value={draft.categoryId}
          onChange={(categoryId) => {
            set({ categoryId });
          }}
        />
      ) : null}

      {draft.variants.map((variant, v) => {
        const at = `v${String(v)}`;
        return (
          <VariantFields
            key={variant.key}
            at={at}
            several={several}
            variant={variant}
            problems={problems}
            title={several ? `Variant ${String(v + 1)}` : "How it is sold"}
            onChange={(change) => {
              setVariant(variant.key, change);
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
        );
      })}
      <Button
        label={
          several
            ? "Add another variant"
            : "It comes in sizes or colours: add a variant"
        }
        tone="secondary"
        onPress={() => {
          set({ variants: [...draft.variants, newVariant()] });
        }}
      />

      {draft.kind === "STOCKED" ? (
        <>
          <SectionTitle>More options</SectionTitle>
          <Agree
            checked={draft.tracksBatches}
            onChange={(tracksBatches) => {
              set({ tracksBatches });
            }}
            label="Keep batches and expiry dates, for medicines and food that expire."
          />
        </>
      ) : null}
    </Screen>
  );
}

const UNITS = ["piece", "pack", "bottle", "sachet", "kg", "litre", "yard"];
/** No unit is called this: it is longer than one may be. */
const OTHER = "another unit, typed by hand";

/** What one of a thing is on the shelf, which its stock is kept in. */
function CountedIn({
  onChange,
  problem,
  value,
}: {
  onChange: (value: string) => void;
  problem: string | undefined;
  value: string;
}) {
  const [typing, setTyping] = useState(value !== "" && !UNITS.includes(value));
  return (
    <>
      <Text style={{ color: color.label, fontSize: font.small }}>
        Stock is counted in
      </Text>
      <Pills
        value={typing ? OTHER : value}
        onChange={(next) => {
          setTyping(next === OTHER);
          onChange(next === OTHER ? "" : next);
        }}
        options={[
          ...UNITS.map((unit) => ({ label: unit, value: unit })),
          { label: "Something else", value: OTHER },
        ]}
      />
      {typing || problem ? (
        <Field
          placeholder="tin"
          label="What do you count it in?"
          value={value}
          onChangeText={onChange}
          error={problem}
          autoCapitalize="none"
          maxLength={20}
        />
      ) : null}
    </>
  );
}

function VariantFields({
  at,
  onChange,
  onRemove,
  problems,
  several,
  title,
  variant,
}: {
  at: string;
  onChange: (change: Partial<VariantDraft>) => void;
  onRemove: (() => void) | null;
  problems: ProductFormProblems;
  several: boolean;
  title: string;
  variant: VariantDraft;
}) {
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      {several ? (
        <Field
          placeholder="500 g"
          label="Variant"
          value={variant.name}
          onChangeText={(name) => {
            onChange({ name });
          }}
          error={problems[`${at}.name`]}
          maxLength={80}
        />
      ) : null}
      <CountedIn
        value={variant.baseUnit}
        problem={problems[`${at}.baseUnit`]}
        onChange={(baseUnit) => {
          onChange({ baseUnit });
        }}
      />
      {variant.units.map((unit, u) => (
        <Unit
          key={unit.key}
          at={`${at}.u${String(u)}`}
          baseUnit={variant.baseUnit}
          unit={unit}
          problems={problems}
          onChange={(changed) => {
            onChange({
              units: variant.units.map((held) =>
                held.key === unit.key ? changed : held,
              ),
            });
          }}
          onRemove={
            variant.units.length > 1
              ? () => {
                  onChange({
                    units: variant.units.filter(
                      (held) => held.key !== unit.key,
                    ),
                  });
                }
              : null
          }
        />
      ))}
      <Button
        label="Add another way it is sold"
        tone="secondary"
        onPress={() => {
          onChange({
            units: [...variant.units, { ...newUnit(), holds: "", name: "" }],
          });
        }}
      />
      {onRemove ? (
        <Button label="Remove this variant" tone="text" onPress={onRemove} />
      ) : null}
    </>
  );
}
