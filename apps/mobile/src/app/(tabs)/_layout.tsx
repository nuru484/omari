import { can } from "@omari/core";
import { Tabs } from "expo-router/js-tabs";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Boxes,
  Ellipsis,
  House,
  type LucideIcon,
  ReceiptText,
  ShoppingBag,
} from "../../ui/icons";
import { InTabs } from "../../ui/kit";
import { useBusiness } from "../../ui/manage";
import { color } from "../../ui/theme";

/** The one you are on is filled with gold; the rest are outlines. */
const icon = (Icon: LucideIcon) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return (
      <Icon
        size={24}
        color={focused ? color.text : color.caps}
        fill={focused ? color.primary : "transparent"}
        strokeWidth={1.8}
      />
    );
  };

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
          tabBarActiveTintColor: color.text,
          tabBarInactiveTintColor: color.caps,
          tabBarHideOnKeyboard: true,
          tabBarLabelStyle: s.label,
          tabBarIconStyle: s.icon,
          tabBarStyle: [s.bar, { height: 64 + insets.bottom }],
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
            options={{ tabBarIcon: icon(ShoppingBag), title: "Sell" }}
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
    borderTopWidth: 1,
    borderTopColor: color.line,
    backgroundColor: color.surface,
    paddingTop: 8,
    elevation: 0,
  },
  icon: { width: 40, height: 28 },
  label: { fontFamily: "Host-400", fontSize: 12, marginTop: 2 },
});
