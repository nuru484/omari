import {
  can,
  componentLine,
  Cost,
  Quantity,
  type RecipeVersionView,
  type RecipeView,
} from "@omari/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { failureText } from "../../lib/auth-form";
import { type IngredientDraft, recipeComponents } from "../../lib/catalogue";
import { formatDate } from "../../lib/format";
import { catalogue } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Field,
  Loading,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";
import { UnitPicker } from "../../ui/unit-picker";

const cedis = (wire: string) => Cost.format(Cost.fromWire(wire));
const itemName = (recipe: Pick<RecipeView, "product" | "variant">) =>
  recipe.variant ? `${recipe.product}, ${recipe.variant}` : recipe.product;

/** The ingredients of a version, each with what that much costs now for who may see cost. */
function Ingredients({ version }: { version: RecipeVersionView }) {
  if (version.components.length === 0)
    return <Body muted>It uses nothing up: no ingredients.</Body>;
  return (
    <>
      {version.components.map((one) => (
        <Body key={one.variantId}>
          {`${componentLine(one)}${
            one.cost === undefined
              ? ""
              : one.cost === null
                ? ". No cost on record"
                : `. ${cedis(one.cost)}`
          }`}
        </Body>
      ))}
    </>
  );
}

/**
 * UI-SPEC 4.6 items 184 and 185: one item's recipe, and changing it.
 * Each ingredient is something counted in stock, entered in a way it is
 * packed. Saving writes a new version; sales already made keep theirs.
 */
export default function Recipe() {
  const { id: variantId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => catalogue.recipe(id, variantId),
    `${id}|${variantId}`,
  );
  const [saved, setSaved] = useState<null | RecipeView>(null);
  const [lines, setLines] = useState<IngredientDraft[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const recipe = saved ?? data;

  const back = () => {
    if (picking) setPicking(false);
    else if (lines) setLines(null);
    else router.back();
  };
  if (problem)
    return (
      <Screen title="Recipe" onBack={back}>
        <LoadProblem text={problem} onRetry={() => void reload()} />
      </Screen>
    );
  if (recipe === null) return <Loading label="Opening the recipe" />;

  const manages =
    business !== null &&
    can(business.role, "recipe.manage") &&
    business.status === "APPROVED";
  const [current, ...older] = recipe.versions;

  if (lines && picking)
    return (
      <UnitPicker
        businessId={id}
        title="Which ingredient?"
        onCancel={() => {
          setPicking(false);
        }}
        onPick={(picked) => {
          setLines([
            ...lines,
            {
              name: picked.name,
              typed: "",
              unit: { factor: picked.unit.factor, name: picked.unit.name },
              variantId: picked.variantId,
            },
          ]);
          setPicking(false);
        }}
      />
    );

  if (lines) {
    const components = recipeComponents(lines);
    const save = () => {
      setChecked(true);
      if (components === null) return;
      setBusy(true);
      setFailure(undefined);
      catalogue
        .saveRecipe(id, variantId, components)
        .then(
          (next) => {
            setSaved(next);
            setLines(null);
            toast(`Saved as version ${String(next.version ?? 1)}.`);
          },
          (error: unknown) => {
            setFailure(failureText(error));
          },
        )
        .finally(() => {
          setBusy(false);
        });
    };
    return (
      <Screen
        title="Change the recipe"
        subtitle={itemName(recipe)}
        onBack={back}
        footer={<Button label="Save the recipe" busy={busy} onPress={save} />}
      >
        {failure ? <Banner tone="danger" text={failure} /> : null}
        <Body muted>
          {`What one ${recipe.baseUnit} uses up. Saving makes a new version; sales already made keep the recipe they were sold under.`}
        </Body>
        {lines.length === 0 ? (
          <Body muted>No ingredients yet. Add the first one.</Body>
        ) : null}
        {lines.map((line, at) => (
          <IngredientFields
            // The same ingredient may be there twice, in two ways it is packed.
            key={`${line.variantId}|${line.unit.name}|${String(at)}`}
            line={line}
            problem={
              checked && recipeComponents([line]) === null
                ? "Enter how much, such as 1 or 0.25."
                : undefined
            }
            onTyped={(typed) => {
              setLines(
                lines.map((held, index) =>
                  index === at ? { ...held, typed } : held,
                ),
              );
            }}
            onRemove={() => {
              setLines(lines.filter((_held, index) => index !== at));
            }}
          />
        ))}
        <Button
          label={
            lines.length === 0 ? "Add an ingredient" : "Add another ingredient"
          }
          tone="secondary"
          onPress={() => {
            setPicking(true);
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title={itemName(recipe)}
      subtitle={
        current ? `Recipe, version ${String(current.number)}` : "No recipe yet"
      }
      onBack={back}
      onRefresh={reload}
      {...(manages
        ? {
            footer: (
              <Button
                label={current ? "Change the recipe" : "Write the recipe"}
                onPress={() => {
                  setChecked(false);
                  setFailure(undefined);
                  setLines(
                    (current?.components ?? []).map((one) => ({
                      name: one.variant
                        ? `${one.product}, ${one.variant}`
                        : one.product,
                      typed: Quantity.format(Quantity.fromWire(one.quantity)),
                      unit: { factor: "1000", name: one.baseUnit },
                      variantId: one.variantId,
                    })),
                  );
                }}
              />
            ),
          }
        : {})}
    >
      {current ? (
        <>
          {recipe.cost !== undefined ? (
            <Body>
              {recipe.cost === null
                ? `What one ${recipe.baseUnit} costs to make is not known: its ingredients have no cost on record.`
                : `One ${recipe.baseUnit} costs ${cedis(recipe.cost)} to make, at what the ingredients cost now.`}
            </Body>
          ) : null}
          <SectionTitle>{`What one ${recipe.baseUnit} uses up`}</SectionTitle>
          <Ingredients version={current} />
          <Body muted>
            {`Written ${formatDate(new Date(current.createdAt))}${current.createdBy ? ` by ${current.createdBy}` : ""}.`}
          </Body>
        </>
      ) : (
        <Banner
          tone="warning"
          text="It has no recipe yet. Until it has one, selling it uses nothing up and it has no cost."
        />
      )}
      {older.length > 0 ? (
        <>
          <SectionTitle>Earlier versions</SectionTitle>
          {older.slice(0, 5).map((version) => (
            <Body key={version.number} muted>
              {`Version ${String(version.number)}, ${formatDate(new Date(version.createdAt))}: ${
                version.components.map(componentLine).join("; ") ||
                "no ingredients"
              }.`}
            </Body>
          ))}
          {older.length > 5 ? (
            <Body muted>Older versions are in Omari on the web.</Body>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function IngredientFields({
  line,
  onRemove,
  onTyped,
  problem,
}: {
  line: IngredientDraft;
  onRemove: () => void;
  onTyped: (typed: string) => void;
  problem: string | undefined;
}) {
  return (
    <>
      <SectionTitle>{line.name}</SectionTitle>
      <Field
        placeholder="2"
        label={`How many ${line.unit.name}`}
        value={line.typed}
        onChangeText={onTyped}
        error={problem}
        keyboardType="decimal-pad"
        maxLength={12}
      />
      <Button label="Remove this ingredient" tone="text" onPress={onRemove} />
    </>
  );
}
