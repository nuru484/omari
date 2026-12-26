import { router } from "expo-router";

import { Body, Button, Row, Screen } from "../../ui/kit";

/**
 * UI-SPEC 4.2 item 62: the four ways to put the first products in. It can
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
      <Body>Start with a few and add the rest as you go.</Body>
      <Row
        title="Choose from our list"
        detail="Tick what you sell and give your price"
        onPress={() => {
          router.push("/manage/starter-products");
        }}
      />
      <Row
        title="Scan a barcode"
        onPress={() => {
          router.push("/manage/scan");
        }}
      />
      <Row
        title="Type it in"
        onPress={() => {
          router.push("/manage/product-edit");
        }}
      />
      <Body muted>Have many? Import a spreadsheet on the Omari website.</Body>
    </Screen>
  );
}
