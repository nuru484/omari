import { can } from "@omari/core";
import { Tabs } from "expo-router/js-tabs";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Boxes,
  Ellipsis,
  House,
  type LucideIcon,
  ReceiptText,
  ShoppingBasket,
} from "../../ui/icons";
import { InTabs } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { color } from "../../ui/theme";

const icon = (Icon: LucideIcon) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return (
      <Icon
        size={24}
        color={focused ? color.link : color.muted}
        strokeWidth={focused ? 2.4 : 1.9}
      />
    );
  };

/** The counter stands out: it is what the phone is for. In line with the rest, on gold. */
function SellIcon() {
  return (
    <View style={s.sell}>
      <ShoppingBasket size={22} color={color.onPrimary} strokeWidth={2.3} />
    </View>
  );
}

/**
 * The tabs along the bottom, for the role of whoever is signed in: nobody
 * is shown a counter or shelves they do not work with.
 */
export default function TabsLayout() {
  const business = useBusiness();
  const insets = useSafeAreaInsets();
  const role = business?.role;
  const sells = role !== undefined && can(role, "sale.create");
  // A cashier sees what is left as they sell; the shelves are not theirs.
  const stocks = role !== undefined && can(role, "stock.receive");
  return (
    <InTabs.Provider value={true}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: color.bg },
          tabBarActiveTintColor: color.link,
          tabBarInactiveTintColor: color.muted,
          tabBarHideOnKeyboard: true,
          tabBarLabelStyle: s.label,
          tabBarIconStyle: s.icon,
          tabBarStyle: [s.bar, { height: 66 + insets.bottom }],
          tabBarAllowFontScaling: false,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{ tabBarIcon: icon(House), title: "Home" }}
        />
        <Tabs.Protected guard={sells}>
          <Tabs.Screen
            name="sales"
            options={{ tabBarIcon: icon(ReceiptText), title: "Sales" }}
          />
          <Tabs.Screen
            name="sell"
            options={{ tabBarIcon: SellIcon, title: "Sell" }}
          />
        </Tabs.Protected>
        <Tabs.Protected guard={stocks}>
          <Tabs.Screen
            name="stock"
            options={{ tabBarIcon: icon(Boxes), title: "Stock" }}
          />
        </Tabs.Protected>
        <Tabs.Screen
          name="more"
          options={{ tabBarIcon: icon(Ellipsis), title: "More" }}
        />
      </Tabs>
    </InTabs.Provider>
  );
}

const s = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.surface,
    paddingTop: 7,
    elevation: 0,
  },
  // Every mark sits in the same box, so every word is on one line.
  icon: { width: 58, height: 32 },
  label: { fontFamily: "Poppins-600", fontSize: 11.5, marginTop: 4 },
  sell: {
    width: 58,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
  },
});
