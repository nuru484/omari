import { router } from "expo-router";

import { Body, Button, Row, Screen } from "../../ui/kit";

/**
 * UI-SPEC 4.2 item 62: the three ways to put the first products in. It can
 * be left at any time; products can always be added later from Manage.
 */
export default function FirstProducts() {
  return (
    <Screen
      title="Add what you sell"
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Not now"
          tone="text"
          onPress={() => {
            router.back();
          }}
        />
      }
    >
      <Body>
        Omari needs your products and their prices before you can sell. Start
        with a few; you can add the rest as you go.
      </Body>
      <Row
        title="Scan a barcode"
        detail="Point the camera at a pack, then type its name and price"
        onPress={() => {
          router.push("/manage/scan");
        }}
      />
      <Row
        title="Type it in"
        detail="For things with no barcode"
        onPress={() => {
          router.push("/manage/product-edit");
        }}
      />
      <Body muted>
        Have many products? On a computer, sign in to Omari on the web, open
        Products and choose Import to add them all from a spreadsheet.
      </Body>
    </Screen>
  );
}
