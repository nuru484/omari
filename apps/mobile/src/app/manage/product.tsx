import {
  can,
  Money,
  PRODUCT_KIND_WORDS,
  type ProductView,
  unitExample,
} from "@omari/core";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Fragment, useCallback, useState } from "react";
import { Image } from "react-native";

import { failureText } from "../../lib/auth-form";
import { CameraRefused, capturePhoto } from "../../lib/capture";
import { API_URL, catalogue } from "../../lib/runtime";
import { confirm } from "../../ui/confirm";
import { Figures, Head, Heading } from "../../ui/detail";
import {
  Archive,
  ArchiveRestore,
  Camera,
  Image as ImageIcon,
  NotebookPen,
  Package,
  Pencil,
  ScanBarcode,
  Trash2,
} from "../../ui/icons";
import { Banner, Button, Group, Loading, Row, Screen } from "../../ui/kit";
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
          <Loading kind="detail" label="Opening" />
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
  const picture = (source: "camera" | "gallery") => {
    setFailure(undefined);
    capturePhoto(source, {})
      .then(async (photo) => {
        // Closed without choosing one.
        if (!photo) return;
        toast("Sending the picture.", "info");
        setChanged(await catalogue.setImage(id, product.id, photo));
        toast("Picture saved.");
      })
      .catch((error: unknown) => {
        setFailure(
          error instanceof CameraRefused
            ? "Omari cannot use the camera. Allow it in your phone's settings, or choose from the gallery."
            : failureText(error),
        );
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

  const prices = product.variants.flatMap((variant) =>
    variant.units.map((unit) => BigInt(unit.price)),
  );
  const [least, most] = prices.reduce<[bigint, bigint]>(
    ([low, high], price) => [
      price < low ? price : low,
      price > high ? price : high,
    ],
    [prices[0] ?? 0n, prices[0] ?? 0n],
  );
  return (
    <Screen
      title="Product"
      onBack={back}
      onRefresh={reload}
      {...(manages
        ? {
            footer: archived ? (
              <Button
                icon={ArchiveRestore}
                label="Bring it back"
                busy={busy}
                onPress={() => {
                  change(
                    () => catalogue.setArchived(id, product.id, false),
                    `${product.name} is back in use.`,
                  );
                }}
              />
            ) : (
              <Button
                icon={Pencil}
                label="Edit product"
                onPress={() => {
                  router.push(`/manage/product-edit?id=${product.id}`);
                }}
              />
            ),
          }
        : {})}
    >
      {failure ? <Banner tone="danger" text={failure} /> : null}
      <Head
        name={product.name}
        picture={
          product.imageUrl ? (
            <Image
              source={{ uri: `${API_URL}/v1${product.imageUrl}` }}
              style={{ width: 96, height: 96, borderRadius: 16 }}
              accessibilityIgnoresInvertColors
            />
          ) : undefined
        }
        title={product.name}
        subtitle={PRODUCT_KIND_WORDS[product.kind]}
        badge={
          archived ? { text: "Archived, not sold", tone: "wait" } : undefined
        }
      />
      {prices.length > 1 ? (
        <Figures
          items={[
            {
              label: least === most ? "Price" : "Prices from",
              value: Money.format(Money.of(least)),
            },
            ...(product.variants.length > 1
              ? [{ label: "Kinds", value: String(product.variants.length) }]
              : []),
            { label: "Ways it is sold", value: String(prices.length) },
          ]}
        />
      ) : null}
      {product.variants.map((variant) => (
        <Fragment key={variant.id}>
          <Heading>{variant.name ?? "How it is sold"}</Heading>
          <Group>
            {variant.units.map((unit) => (
              <Row
                key={unit.id}
                icon={unit.barcode ? ScanBarcode : Package}
                title={unit.name.charAt(0).toUpperCase() + unit.name.slice(1)}
                detail={[
                  unitExample(unit, variant.baseUnit),
                  unit.barcode ? `Barcode ${unit.barcode}` : null,
                ]
                  .filter(Boolean)
                  .join(". ")}
                end={cedis(unit.price)}
              />
            ))}
            {product.kind === "RECIPE" ? (
              <Row
                icon={NotebookPen}
                title="Its recipe"
                onPress={() => {
                  router.push(`/manage/recipe?id=${variant.id}`);
                }}
              />
            ) : null}
          </Group>
        </Fragment>
      ))}
      {manages && !archived ? (
        <>
          <Heading>Picture</Heading>
          <Group>
            <Row
              icon={Camera}
              title="Take a photo"
              onPress={() => {
                picture("camera");
              }}
            />
            <Row
              icon={ImageIcon}
              title="Choose from the gallery"
              onPress={() => {
                picture("gallery");
              }}
            />
            {product.imageUrl ? (
              <Row
                danger
                icon={Trash2}
                title="Remove the picture"
                onPress={() => {
                  void confirm({
                    title: "Remove this picture?",
                    body: "The product keeps everything else.",
                    confirm: "Remove it",
                    cancel: "Keep it",
                    tone: "danger",
                  }).then((sure) => {
                    if (sure)
                      change(
                        () => catalogue.removeImage(id, product.id),
                        "Picture removed.",
                      );
                  });
                }}
              />
            ) : null}
            <Row
              danger
              icon={Archive}
              title="Archive this product"
              onPress={() => {
                void archive();
              }}
            />
          </Group>
        </>
      ) : null}
    </Screen>
  );
}
