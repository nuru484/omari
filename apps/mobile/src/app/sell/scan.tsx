import { router } from "expo-router";
import { useState } from "react";

import { findBarcode } from "../../lib/catalogue-local";
import { addItem } from "../../lib/counter";
import { changeDraft, local } from "../../lib/runtime";
import { Banner, Button, Screen } from "../../ui/kit";
import { Scanner } from "../../ui/scanner";

/**
 * UI-SPEC 4.3 item 88: scan to sell. Each scan adds one of the unit the
 * barcode is on, from what the phone holds, and the camera stays open for
 * the next pack.
 */
export default function ScanToSell() {
  const [said, setSaid] = useState<{ ok: boolean; text: string }>();

  const scanned = (barcode: string) => {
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
      <Scanner onCode={scanned} />
    </Screen>
  );
}
