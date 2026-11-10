import { router } from "expo-router";
import { Plus } from "../ui/icons";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { confirm } from "../ui/confirm";
import {
  Banner,
  Body,
  Button,
  Card,
  Empty,
  Field,
  MoneyLine,
  Screen,
  SectionTitle,
  type Status,
  StatusBadge,
} from "../ui/kit";
import { Text } from "../ui/text";
import { color, font, space } from "../ui/theme";
import { toast } from "../ui/toast";

const STATUSES: Status[] = [
  "paid",
  "confirmed",
  "recorded",
  "waiting",
  "checking",
  "failed",
  "unsynced",
];

// The longest realistic name and the largest amount, on the smallest phone.
const LONG_NAME =
  "Nana Akosua Oforiwaa-Boateng Memorial Provisions and Cold Store, Kejetia";

/** UI-SPEC 4.0 item 1: the app's components in their states. */
export default function KitReference() {
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  return (
    <Screen
      title="Kit reference"
      subtitle={LONG_NAME}
      onBack={() => {
        router.back();
      }}
      footer={
        <Button
          label="Primary in a sticky footer"
          busy={busy}
          onPress={() => {
            setBusy(true);
            setTimeout(() => {
              setBusy(false);
            }, 1500);
          }}
        />
      }
    >
      <SectionTitle>Type</SectionTitle>
      <Text style={st.hero}>GHS 1,250.50</Text>
      <Text style={st.title}>Screen title</Text>
      <Body>Body text at 16. Plain words, short sentences.</Body>
      <Body muted>Small and secondary text.</Body>
      <Text style={st.code}>S-7Q4K-2M9X</Text>

      <SectionTitle>Status</SectionTitle>
      <View style={st.wrap}>
        {STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </View>

      <SectionTitle>Banners</SectionTitle>
      <Banner
        tone="offline"
        text="You're offline. Cash and credit sales still work."
      />
      <Banner
        tone="warning"
        text="Update Omari to keep taking payments."
        actionLabel="Update"
        onAction={() => {
          toast("Opens the update screen", "info");
        }}
      />
      <Banner
        tone="danger"
        text="Mobile money is not working right now. Try again soon, or take cash."
      />
      <Banner tone="info" text="Your business is waiting for approval." />

      <SectionTitle>Buttons</SectionTitle>
      <Button label="Primary" onPress={() => undefined} />
      <Button label="Secondary" tone="secondary" onPress={() => undefined} />
      <Button label="Text" tone="text" onPress={() => undefined} />
      <Button label="Remove staff" tone="danger" onPress={() => undefined} />
      <Button
        label="Add product"
        icon={Plus}
        tone="secondary"
        onPress={() => undefined}
      />
      <Button label="Loading" busy onPress={() => undefined} />
      <Button
        label="Show QR"
        disabledReason="QR needs internet. Take cash, or wait until you are online."
        onPress={() => undefined}
      />

      <SectionTitle>Fields</SectionTitle>
      <Field
        label="Business name"
        placeholder="As on your registration"
        help="Customers see this when they pay."
        value={name}
        onChangeText={setName}
      />
      <Field label="Filled" value={LONG_NAME} onChangeText={() => undefined} />
      <Field
        label="Phone number"
        keyboardType="phone-pad"
        value="024 123"
        onChangeText={() => undefined}
        error="Enter a 10-digit Ghana number."
      />
      <Field label="Shop code" value="1234566" editable={false} />

      <SectionTitle>Money lines</SectionTitle>
      <Card>
        <MoneyLine label={LONG_NAME} amount="GHS 1,250,000.00" />
        <MoneyLine label="Discount" amount="-GHS 12.00" />
        <MoneyLine label="Total" amount="GHS 1,249,988.00" total />
      </Card>

      <SectionTitle>Empty list</SectionTitle>
      <Card>
        <Empty
          text="No products yet."
          action={
            <Button label="Add product" icon={Plus} onPress={() => undefined} />
          }
        />
      </Card>

      <SectionTitle>Sheets and toasts</SectionTitle>
      <Button
        label="Confirmation sheet"
        tone="secondary"
        onPress={() => {
          void confirm({
            title: "Record GHS 85.00 from Kwame as cash?",
            body: "This adds to today's cash total.",
            confirm: "Record cash",
          }).then((ok) => {
            toast(ok ? "Recorded" : "Nothing recorded", ok ? "ok" : "info");
          });
        }}
      />
      <Button
        label="Destructive sheet"
        tone="secondary"
        onPress={() => {
          void confirm({
            title: "Remove Ama Mensah from this shop?",
            body: "She will be signed out of every phone. Her past sales stay.",
            confirm: "Remove Ama",
            tone: "danger",
          });
        }}
      />
      <Button
        label="Error toast"
        tone="secondary"
        onPress={() => {
          toast("Could not save. Check your internet and try again.", "error");
        }}
      />
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: {
    fontSize: font.hero,
    fontWeight: "700",
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  title: { fontSize: font.title, fontWeight: "700", color: color.text },
  code: { fontFamily: "monospace", fontSize: font.body, color: color.text },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
