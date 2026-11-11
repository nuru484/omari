import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";

import { scannedBarcode } from "../lib/catalogue";
import { Banner, Body, Button } from "./kit";
import { color, radius, space } from "./theme";

/** How long the same barcode is ignored after a scan, so one pass of a pack reads once. */
const SAME_CODE_MS = 1500;

/**
 * The camera, reading barcodes: it asks for the camera first, says what to
 * do when the phone refuses it, and has a light for a dark shelf. Each
 * barcode read is handed over once.
 */
export function Scanner({ onCode }: { onCode: (barcode: string) => void }) {
  const [permission, ask] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const last = useRef({ at: 0, code: "" });

  const scanned = (raw: string) => {
    const barcode = scannedBarcode(raw);
    const now = Date.now();
    if (!barcode) return;
    if (last.current.code === barcode && now - last.current.at < SAME_CODE_MS)
      return;
    last.current = { at: now, code: barcode };
    onCode(barcode);
  };

  if (permission?.granted)
    return (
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
    );
  if (permission && !permission.canAskAgain)
    return (
      <>
        <Banner
          tone="warning"
          text="Omari cannot use the camera. Allow it in your phone's settings, or find the item by name."
        />
        <Button
          label="Open settings"
          tone="secondary"
          onPress={() => {
            void Linking.openSettings();
          }}
        />
      </>
    );
  return (
    <>
      <Body>Omari needs the camera to read barcodes. Nothing is recorded.</Body>
      <Button
        label="Allow the camera"
        onPress={() => {
          void ask();
        }}
      />
    </>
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
