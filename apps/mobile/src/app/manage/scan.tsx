import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { failureText } from "../../lib/auth-form";
import { scannedBarcode } from "../../lib/catalogue";
import { findBarcode } from "../../lib/catalogue-local";
import { catalogue, local } from "../../lib/runtime";
import {
  Banner,
  Body,
  Button,
  Field,
  Screen,
  SectionTitle,
} from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { color, radius, space } from "../../ui/theme";

type Found =
  | { barcode: string; kind: "unknown" }
  | { kind: "looking" }
  | { kind: "ready" };

/**
 * UI-SPEC 4.2 items 68 and 69: scan a product's barcode. A barcode the
 * business knows opens its product; one it does not offers to add a
 * product with it, or to put it on a product already there. Where the
 * camera cannot be used, the code is typed instead.
 *
 * ponytail: the scan sound and its mute setting, and a buzz on each scan,
 * join when the counter scans to sell (build plan 3.1).
 */
export default function Scanner() {
  const business = useBusiness();
  const id = business?.businessId ?? "";
  const [permission, ask] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<Found>({ kind: "ready" });
  const [last, setLast] = useState<string>();
  const [problem, setProblem] = useState<string>();
  // The camera reports the same code many times a second: one at a time.
  const busy = useRef(false);

  const look = (raw: string) => {
    if (busy.current) return;
    const barcode = scannedBarcode(raw);
    if (!barcode) {
      setProblem("That is not a product barcode. Try the one on the pack.");
      return;
    }
    busy.current = true;
    setLast(barcode);
    setProblem(undefined);
    setFound({ kind: "looking" });
    // What the phone holds answers at once and with no network; a barcode
    // added since its last sync is asked of the server.
    local((db) => findBarcode(db, barcode))
      .then(async (held) => {
        if (held) return held.productId;
        const { products } = await catalogue.products(id, { search: barcode });
        // A search also matches names: only one match is the barcode's product.
        return products.length === 1 ? products[0]?.id : undefined;
      })
      .then(
        (productId) => {
          if (productId) router.replace(`/manage/product?id=${productId}`);
          else setFound({ barcode, kind: "unknown" });
        },
        (error: unknown) => {
          setProblem(failureText(error));
          setFound({ kind: "ready" });
        },
      )
      .finally(() => {
        busy.current = false;
      });
  };
  const again = () => {
    setFound({ kind: "ready" });
    setTyped("");
  };

  return (
    <Screen
      title="Scan a barcode"
      onBack={() => {
        router.back();
      }}
    >
      {problem ? <Banner tone="danger" text={problem} /> : null}
      {found.kind === "unknown" ? (
        <>
          <SectionTitle>This barcode is new</SectionTitle>
          <Body>{`No product of yours has the barcode ${found.barcode} yet.`}</Body>
          <Button
            label="Add it as a new product"
            onPress={() => {
              router.replace(`/manage/product-edit?barcode=${found.barcode}`);
            }}
          />
          <Button
            label="Put it on a product I already have"
            tone="secondary"
            onPress={() => {
              router.replace(`/manage/products?barcode=${found.barcode}`);
            }}
          />
          <Button label="Scan another" tone="text" onPress={again} />
        </>
      ) : (
        <>
          {permission?.granted ? (
            <>
              <View style={s.viewport}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  enableTorch={torch}
                  barcodeScannerSettings={{
                    barcodeTypes: [
                      "ean13",
                      "ean8",
                      "upc_a",
                      "upc_e",
                      "code128",
                      "code39",
                      "itf14",
                    ],
                  }}
                  onBarcodeScanned={
                    found.kind === "ready"
                      ? ({ data }) => {
                          look(data);
                        }
                      : undefined
                  }
                />
              </View>
              <Body muted>
                {found.kind === "looking"
                  ? "Looking it up"
                  : last
                    ? `Last scan: ${last}`
                    : "Hold the barcode inside the frame."}
              </Body>
              <Button
                label={torch ? "Turn the light off" : "Turn the light on"}
                tone="secondary"
                onPress={() => {
                  setTorch((on) => !on);
                }}
              />
            </>
          ) : permission && !permission.canAskAgain ? (
            <>
              <Banner
                tone="warning"
                text="Omari cannot use the camera. Allow it in your phone's settings, or type the barcode below."
              />
              <Button
                label="Open settings"
                tone="secondary"
                onPress={() => {
                  void Linking.openSettings();
                }}
              />
            </>
          ) : (
            <>
              <Body>
                Omari needs the camera to read barcodes. Nothing is recorded.
              </Body>
              <Button
                label="Allow the camera"
                onPress={() => {
                  void ask();
                }}
              />
            </>
          )}
          <SectionTitle>Or type it</SectionTitle>
          <Field
            placeholder="6001234567890"
            label="Barcode"
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={() => {
              look(typed);
            }}
            help="The digits under the bars."
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            maxLength={32}
          />
          <Button
            label="Look it up"
            tone="secondary"
            busy={found.kind === "looking"}
            onPress={() => {
              look(typed);
            }}
          />
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  viewport: {
    aspectRatio: 4 / 3,
    backgroundColor: color.text,
    borderRadius: radius.control,
    marginBottom: space.sm,
    overflow: "hidden",
  },
});
