import {
  can,
  Money,
  PRODUCT_KIND_WORDS,
  type ProductView,
  unitExample,
} from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";

import { failureText } from "../../lib/auth-form";
import { catalogue } from "../../lib/runtime";
import { PhotoField } from "../../ui/apply";
import { confirm } from "../../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Loading,
  Row,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { LoadProblem, useBusiness, useRemote } from "../../ui/manage";
import { toast } from "../../ui/toast";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));

/**
 * UI-SPEC 4.2 item 64: a product as it stands: its variants, the units each
 * is sold in and their prices. Whoever may change the catalogue can edit
 * it, picture it, archive it and bring it back. Stock per branch and cost
 * join it with the stock ledger (build plan 2.3).
 */
export default function ProductRecord() {
  const { id: productId = "" } = useLocalSearchParams<{ id?: string }>();
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const { data, problem, reload } = useRemote(
    () => catalogue.product(id, productId),
    `${id}|${productId}`,
  );
  // Coming back from the form shows what was just saved.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const [changed, setChanged] = useState<null | ProductView>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const product = changed?.id === productId ? changed : data;
  const manages =
    business !== null &&
    can(business.role, "catalogue.manage") &&
    business.status === "APPROVED";
  const back = () => {
    router.back();
  };

  if (!product)
    return (
      <Screen title="Product" onBack={back}>
        {problem ? (
          <LoadProblem text={problem} onRetry={() => void reload()} />
        ) : (
          <Loading label="Opening" />
        )}
      </Screen>
    );
  const archived = product.status === "ARCHIVED";

  const change = (work: () => Promise<ProductView>, said: string) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .then(
        (saved) => {
          setChanged(saved);
          toast(said);
        },
        (error: unknown) => {
          setFailure(failureText(error));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  const archive = async () => {
    const sure = await confirm({
      title: `Archive ${product.name}?`,
      body: "It leaves the lists people sell and count from. Its history and stock are kept, and it can be brought back.",
      confirm: "Archive",
      cancel: "Keep it",
    });
    if (sure)
      change(
        () => catalogue.setArchived(id, product.id, true),
        `${product.name} is archived.`,
      );
  };

  return (
    <Screen
      title={product.name}
      subtitle={PRODUCT_KIND_WORDS[product.kind]}
      onBack={back}
      onRefresh={reload}
      {...(manages && !archived
        ? {
            footer: (
              <Button
                label="Change this product"
                onPress={() => {
                  router.push(`/manage/product-edit?id=${product.id}`);
                }}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      {archived ? (
        <Banner
          tone="warning"
          text="This product is archived. It is not sold or counted, and its history is kept."
        />
      ) : null}
      {product.variants.map((variant) => (
        <ProductVariant key={variant.id} variant={variant} />
      ))}
      {product.kind === "RECIPE"
        ? product.variants.map((variant) => (
            <Row
              key={variant.id}
              title={variant.name ? `Recipe: ${variant.name}` : "Its recipe"}
              detail="What one of it uses up when it is sold"
              onPress={() => {
                router.push(`/manage/recipe?id=${variant.id}`);
              }}
            />
          ))
        : null}
      {manages && !archived ? (
        <>
          <PhotoField
            label="Picture"
            help="A clear photo helps your staff pick the right thing."
            added={product.imageUrl !== null}
            onPhoto={async (photo) => {
              setChanged(await catalogue.setImage(id, product.id, photo));
            }}
          />
          {product.imageUrl ? (
            <Button
              label="Remove the picture"
              tone="text"
              onPress={() => {
                change(
                  () => catalogue.removeImage(id, product.id),
                  "Picture removed.",
                );
              }}
            />
          ) : null}
          <Button
            label="Archive this product"
            tone="secondary"
            busy={busy}
            onPress={() => {
              void archive();
            }}
          />
        </>
      ) : null}
      {manages && archived ? (
        <Button
          label="Bring it back"
          busy={busy}
          onPress={() => {
            change(
              () => catalogue.setArchived(id, product.id, false),
              `${product.name} is back in use.`,
            );
          }}
        />
      ) : null}
    </Screen>
  );
}

function ProductVariant({
  variant,
}: {
  variant: ProductView["variants"][number];
}) {
  return (
    <>
      <SectionTitle>{variant.name ?? "How it is sold"}</SectionTitle>
      <Body muted>{`Counted in ${variant.baseUnit}.`}</Body>
      {variant.units.map((unit) => (
        <Body key={unit.id}>
          {[
            `${unit.name}, ${cedis(unit.price)}`,
            unitExample(unit, variant.baseUnit),
            unit.barcode ? `Barcode ${unit.barcode}` : null,
          ]
            .filter(Boolean)
            .join(". ")}
        </Body>
      ))}
    </>
  );
}
