"use client";

import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  componentLine,
  type MembershipView,
  type ProductRow,
  Quantity,
  type RecipeComponentView,
  type RecipeView,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton, RecordSkeleton } from "@/components/skeletons";
import {
  ChangeError,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { cost } from "@/components/stock/shared";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useLazyProductQuery,
  useProductsQuery,
  useRecipeQuery,
  useRecipesQuery,
  useSaveRecipeMutation,
} from "@/redux/catalogue-api";

const itemName = (row: { product: string; variant: null | string }) =>
  row.variant ? `${row.product}, ${row.variant}` : row.product;

/**
 * UI-SPEC 4.6 item 186: what the business makes to order, each with the
 * recipe in force. A recipe says what one of the item uses up, so that
 * selling it takes the ingredients out of stock.
 */
export function Recipes({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}`;
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const found = useRecipesQuery({
    businessId,
    ...(after ? { after } : {}),
    limit,
  });
  const rows = found.data?.recipes ?? [];
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <p className="type-help">
          <ButtonLink variant="link" size="sm" href={`${base}/products`}>
            Products
          </ButtonLink>
        </p>
        <h1 className="sr-only">Recipes</h1>
        <p className="type-help max-w-prose">
          What each thing you make to order uses up. When one is sold, its
          ingredients leave your stock, and the sale is costed at what they
          cost. Changing a recipe never changes a sale already made.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? after
              ? "No more."
              : "Nothing is made to order yet. To sell something made from ingredients, like a plate of food, add a product and keep it as Made to order."
            : undefined
        }
        skeleton={<ListSkeleton end="badge" />}
      />
      {rows.length > 0 ? (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.variantId} className="list-line grid gap-1">
              <Link
                href={`${base}/recipes/${row.variantId}`}
                className="type-body w-fit max-w-full font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
              >
                {itemName(row)}
              </Link>
              {row.version === null ? (
                <div>
                  <Badge variant="warning">No recipe yet</Badge>
                </div>
              ) : (
                <p className="type-help">
                  Version {row.version}, {row.components}{" "}
                  {row.components === 1 ? "ingredient" : "ingredients"} a{" "}
                  {row.baseUnit}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <Pager
        shown={rows.length}
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        onPage={setAfter}
        words={{ first: "From the start", more: "More" }}
      />
    </section>
  );
}

/** An ingredient as the form holds it: how much is typed, in its own unit. */
interface Draft {
  baseUnit: string;
  name: string;
  typed: string;
  variantId: string;
}

/** What was typed as how much, in thousandths, or null when it is not more than nothing. */
function typedQuantity(text: string): null | string {
  try {
    const quantity = Quantity.parse(text.trim());
    return quantity > 0n ? Quantity.toWire(quantity) : null;
  } catch {
    return null;
  }
}

/** Finds something counted in stock, by name or barcode, to use as an ingredient. */
function IngredientPicker({
  businessId,
  onPick,
  taken,
}: {
  businessId: string;
  onPick: (ingredient: Omit<Draft, "typed">) => void;
  taken: readonly string[];
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState<string>();
  const [open, setOpen] = useState<null | ProductRow>(null);
  const found = useProductsQuery(
    { businessId, ...(search ? { search } : {}) },
    { skip: search === undefined },
  );
  const [load, product] = useLazyProductQuery();
  /** Hands the ingredient over and clears the search: the next one starts clean. */
  const pick = (ingredient: Omit<Draft, "typed">) => {
    onPick(ingredient);
    setOpen(null);
    setSearch(undefined);
    setTyped("");
  };
  const rows = (found.data?.products ?? []).filter(
    (row) => row.kind === "STOCKED",
  );
  const choose = (row: ProductRow) => {
    void load({ businessId, productId: row.id }).then((result) => {
      const variants = (result.data?.variants ?? []).filter(
        (variant) => variant.status === "ACTIVE",
      );
      const [only] = variants;
      // One way it is counted: that is the ingredient. More: ask which.
      if (variants.length === 1 && only)
        pick({
          baseUnit: only.baseUnit,
          name: row.name,
          variantId: only.id,
        });
      else setOpen(row);
    });
  };
  const variants =
    open && product.data?.id === open.id
      ? product.data.variants.filter((variant) => variant.status === "ACTIVE")
      : [];
  return (
    <div className="grid gap-3 panel">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(null);
          setSearch(typed.trim());
        }}
      >
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-search`}>
            Find an ingredient by name or barcode
          </FieldLabel>
          <Input
            placeholder="Name or barcode"
            id={`${id}-search`}
            type="search"
            value={typed}
            maxLength={120}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      <ChangeError error={found.error ?? product.error} />
      {open ? (
        <div className="grid gap-2">
          <p className="type-help [overflow-wrap:anywhere]">
            Which {open.name}?
          </p>
          <ul className="grid gap-2">
            {variants.map((variant) => (
              <li key={variant.id}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto w-full justify-start py-2 text-left whitespace-normal [overflow-wrap:anywhere]"
                  disabled={taken.includes(variant.id)}
                  onClick={() => {
                    pick({
                      baseUnit: variant.baseUnit,
                      name: variant.name
                        ? `${open.name}, ${variant.name}`
                        : open.name,
                      variantId: variant.id,
                    });
                  }}
                >
                  {variant.name ?? open.name}, counted in {variant.baseUnit}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : search === undefined ? null : found.isFetching ? (
        <p className="type-help">Finding</p>
      ) : rows.length === 0 ? (
        <p className="type-help">
          Nothing counted in stock matches. An ingredient is a product kept as
          Counted in stock.
        </p>
      ) : (
        <ul className="grid gap-2">
          {rows.slice(0, 12).map((row) => (
            <li key={row.id}>
              <Button
                type="button"
                variant="outline"
                className="h-auto w-full justify-start py-2 text-left whitespace-normal [overflow-wrap:anywhere]"
                onClick={() => {
                  choose(row);
                }}
              >
                {row.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** UI-SPEC 4.6 item 187: write the recipe, ingredient by ingredient. Saving makes a new version. */
function RecipeForm({
  businessId,
  onDone,
  recipe,
}: {
  businessId: string;
  onDone: () => void;
  recipe: RecipeView;
}) {
  const id = useId();
  const [save, state] = useSaveRecipeMutation();
  const [lines, setLines] = useState<Draft[]>(() =>
    (recipe.versions[0]?.components ?? []).map((one) => ({
      baseUnit: one.baseUnit,
      name: itemName(one),
      typed: Quantity.format(Quantity.fromWire(one.quantity)),
      variantId: one.variantId,
    })),
  );
  const [checked, setChecked] = useState(false);
  const wrong = lines.some((line) => typedQuantity(line.typed) === null);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (wrong) return;
    void save({
      businessId,
      components: lines.map((line) => ({
        quantity: typedQuantity(line.typed) ?? "0",
        variantId: line.variantId,
      })),
      variantId: recipe.variantId,
    }).then((result) => {
      if (!result.error) onDone();
    });
  };
  return (
    <div className="grid gap-4 sm:max-w-2xl">
      <h2 className="type-section-title">What one {recipe.baseUnit} uses up</h2>
      <form
        id={`${id}-form`}
        onSubmit={submit}
        noValidate
        className="grid gap-3"
      >
        <ChangeError error={state.error} />
        {lines.length === 0 ? (
          <p className="type-body text-muted-foreground">
            No ingredients yet. Find the first one below.
          </p>
        ) : (
          <ul className="grid gap-3">
            {lines.map((line) => {
              const bad = checked && typedQuantity(line.typed) === null;
              return (
                <li key={line.variantId} className="list-line grid gap-3">
                  <p className="type-body font-semibold [overflow-wrap:anywhere]">
                    {line.name}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_auto] sm:items-end">
                    <Field
                      className="min-w-0"
                      {...(bad ? { "data-invalid": true } : {})}
                    >
                      <FieldLabel htmlFor={`${id}-${line.variantId}`}>
                        How many {line.baseUnit}
                      </FieldLabel>
                      <Input
                        placeholder="2"
                        id={`${id}-${line.variantId}`}
                        value={line.typed}
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={12}
                        aria-invalid={bad ? true : undefined}
                        onChange={(event) => {
                          setLines((now) =>
                            now.map((held) =>
                              held.variantId === line.variantId
                                ? { ...held, typed: event.target.value }
                                : held,
                            ),
                          );
                        }}
                      />
                      {bad ? (
                        <FieldError>
                          Enter how much, such as 1 or 0.25.
                        </FieldError>
                      ) : null}
                    </Field>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setLines((now) =>
                          now.filter(
                            (held) => held.variantId !== line.variantId,
                          ),
                        );
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </form>
      <IngredientPicker
        businessId={businessId}
        taken={lines.map((line) => line.variantId)}
        onPick={(ingredient) => {
          setLines((now) =>
            now.some((held) => held.variantId === ingredient.variantId)
              ? now
              : [...now, { ...ingredient, typed: "" }],
          );
        }}
      />
      <p className="type-help">
        Saving makes a new version. Sales already made keep the recipe they were
        sold under.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" form={`${id}-form`} disabled={state.isLoading}>
          {state.isLoading ? "Saving" : "Save the recipe"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={state.isLoading}
          onClick={onDone}
        >
          Not now
        </Button>
      </div>
    </div>
  );
}

function Ingredients({
  components,
}: {
  components: readonly RecipeComponentView[];
}) {
  if (components.length === 0)
    return (
      <p className="type-body text-muted-foreground">
        It uses nothing up: no ingredients.
      </p>
    );
  return (
    <ul className="grid gap-2">
      {components.map((one) => (
        <li
          key={one.variantId}
          className="list-line flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
        >
          <span className="type-body min-w-0 [overflow-wrap:anywhere]">
            {componentLine(one)}
          </span>
          {one.cost !== undefined ? (
            <span className="type-help whitespace-nowrap">
              {one.cost === null ? "No cost on record" : cost(one.cost)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * UI-SPEC 4.6 item 186: one item's recipe, the version in force first and
 * the ones before it below, each as it was written.
 */
export function RecipeRecord({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const { variantId } = useParams<{ variantId: string }>();
  const found = useRecipeQuery({ businessId, variantId });
  const [editing, setEditing] = useState(false);
  const recipe = found.data;
  const manages = can(me.role, "recipe.manage") && me.status === "APPROVED";
  const [current, ...older] = recipe?.versions ?? [];
  return (
    <section className="grid gap-5">
      <div className="grid gap-1">
        <Link
          href={`/app/b/${businessId}/recipes`}
          className="type-help w-fit hover:underline"
        >
          Back to recipes
        </Link>
        <h1 className="type-page-title [overflow-wrap:anywhere]">
          {recipe ? itemName(recipe) : "Recipe"}
        </h1>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<RecordSkeleton buttons={1} facts={3} parts={1} />}
      />
      {recipe ? (
        editing ? (
          <RecipeForm
            businessId={businessId}
            recipe={recipe}
            onDone={() => {
              setEditing(false);
            }}
          />
        ) : (
          <>
            <div className="grid max-w-prose gap-2">
              {current ? (
                <>
                  <div>
                    <Badge variant="success">Version {current.number}</Badge>
                  </div>
                  <p className="type-help [overflow-wrap:anywhere]">
                    Written {when(current.createdAt)}
                    {current.createdBy ? ` by ${current.createdBy}` : ""}
                  </p>
                </>
              ) : (
                <>
                  <div>
                    <Badge variant="warning">No recipe yet</Badge>
                  </div>
                  <p className="type-body">
                    Until it has one, selling it uses nothing up and it has no
                    cost.
                  </p>
                </>
              )}
              {recipe.cost !== undefined && current ? (
                <p className="type-body">
                  One {recipe.baseUnit} costs{" "}
                  <span className="font-semibold">
                    {recipe.cost === null
                      ? "an unknown amount"
                      : cost(recipe.cost)}
                  </span>{" "}
                  to make, at what the ingredients cost now.
                </p>
              ) : null}
            </div>
            {current ? (
              <div className="grid gap-2 sm:max-w-2xl">
                <h2 className="type-section-title">
                  What one {recipe.baseUnit} uses up
                </h2>
                <Ingredients components={current.components} />
              </div>
            ) : null}
            {manages ? (
              <div>
                <Button
                  onClick={() => {
                    setEditing(true);
                  }}
                >
                  {current ? "Change the recipe" : "Write the recipe"}
                </Button>
              </div>
            ) : null}
            {older.length > 0 ? (
              <div className="grid gap-3 sm:max-w-2xl">
                <h2 className="type-section-title">Earlier versions</h2>
                <ul className="grid gap-4">
                  {older.map((version) => (
                    <li key={version.number} className="grid gap-2">
                      <p className="type-help [overflow-wrap:anywhere]">
                        Version {version.number}, written{" "}
                        {when(version.createdAt)}
                        {version.createdBy ? ` by ${version.createdBy}` : ""}
                      </p>
                      <Ingredients components={version.components} />
                    </li>
                  ))}
                </ul>
                {recipe.versions.length >= 20 ? (
                  <p className="type-help">The latest 20 versions.</p>
                ) : null}
              </div>
            ) : null}
          </>
        )
      ) : null}
    </section>
  );
}
