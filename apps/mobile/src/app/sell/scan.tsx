import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { scannedBarcode } from "../../lib/catalogue";
import { findBarcode } from "../../lib/catalogue-local";
import { addItem } from "../../lib/counter";
import { changeDraft, local } from "../../lib/runtime";
import { Banner, Body, Button, Screen } from "../../ui/kit";
import { color, radius, space } from "../../ui/theme";

/** How long the same barcode is ignored after a scan, so one pass of a pack adds one. */
const SAME_CODE_MS = 1500;

/**
 * UI-SPEC 4.3 item 88: scan to sell. Each scan adds one of the unit the
 * barcode is on, from what the phone holds, and the camera stays open for
 * the next pack.
 */
export default function ScanToSell() {
  const [permission, ask] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string }>();
  const last = useRef({ at: 0, code: "" });

  const scanned = (raw: string) => {
    const barcode = scannedBarcode(raw);
    const now = Date.now();
    if (!barcode) return;
    if (last.current.code === barcode && now - last.current.at < SAME_CODE_MS)
      return;
    last.current = { at: now, code: barcode };
    void local((db) => findBarcode(db, barcode)).then((item) => {
      if (!item) {
        setSaid({ ok: false, text: `No item has the barcode ${barcode}.` });
        return;
      }
      void changeDraft((draft) => addItem(draft, item));
      setSaid({ ok: true, text: `Added ${item.name}, ${item.unit}.` });
    });
  };

  return (
    <Screen
      title="Scan to sell"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Done"
          onPress={() => {
            router.back();
          }}
        />
      }
    >
      {said ? (
        <Banner tone={said.ok ? "info" : "danger"} text={said.text} />
      ) : null}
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
              onBarcodeScanned={({ data }) => {
                scanned(data);
              }}
            />
          </View>
          <Body muted>Hold the barcode inside the frame.</Body>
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
            text="Omari cannot use the camera. Allow it in your phone's settings, or type the barcode on the Sell screen."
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
