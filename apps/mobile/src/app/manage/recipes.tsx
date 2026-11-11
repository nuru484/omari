import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { catalogue } from "../../lib/runtime";
import { Body, Empty, Loading, Row, Screen } from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";

/**
 * UI-SPEC 4.6 item 184: what the business makes to order, each with the
 * recipe in force. Selling one uses up its recipe's ingredients.
 */
export default function Recipes() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(() => catalogue.recipes(id), id);
  // Coming back from changing a recipe shows its new version.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return (
    <Screen
      title="Recipes"
      onBack={() => {
        router.back();
      }}
      onRefresh={reload}
    >
      {problem ? (
        <LoadProblem text={problem} onRetry={() => void reload()} />
      ) : data === null ? (
        <Loading label="Finding your recipes" />
      ) : data.recipes.length === 0 ? (
        <Empty text="Nothing is made to order yet. To sell something made from ingredients, like a plate of food, add a product and keep it as Made to order." />
      ) : (
        <>
          <Body muted>
            What each thing you make to order uses up. When one is sold, its
            ingredients leave your stock.
          </Body>
          {data.recipes.map((row) => (
            <Row
              key={row.variantId}
              title={
                row.variant ? `${row.product}, ${row.variant}` : row.product
              }
              detail={
                row.version === null
                  ? "No recipe yet"
                  : `Version ${String(row.version)}, ${String(row.components)} ${row.components === 1 ? "ingredient" : "ingredients"} a ${row.baseUnit}`
              }
              onPress={() => {
                router.push(`/manage/recipe?id=${row.variantId}`);
              }}
            />
          ))}
          {data.next ? (
            <Body muted>The first 50. The rest are in Omari on the web.</Body>
          ) : null}
        </>
      )}
    </Screen>
  );
}
