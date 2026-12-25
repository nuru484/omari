import { can } from "@omari/core";
import { Tabs } from "expo-router/js-tabs";
import { StyleSheet, View } from "react-native";

import { useLocal } from "../../lib/runtime";
import { activeStaff } from "../../lib/staff";
import {
  Boxes,
  Ellipsis,
  House,
  type LucideIcon,
  ReceiptText,
  ShoppingBasket,
} from "../../ui/icons";
import { InTabs } from "../../ui/kit";
import { useActsAsSelf, useBusiness } from "../../ui/manage";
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

/** The counter stands out: it is what the phone is for. */
function SellIcon() {
  return (
    <View style={s.sell}>
      <ShoppingBasket size={26} color={color.onPrimary} strokeWidth={2.2} />
    </View>
  );
}

/**
 * The tabs along the bottom. What is there follows who holds the phone:
 * nobody is shown a counter they may not use, and Stock, which acts for the
 * person signed in, is theirs alone.
 */
export default function TabsLayout() {
  const business = useBusiness();
  const active = useLocal(activeStaff);
  const self = useActsAsSelf();
  const role = active?.role ?? business?.role;
  const sells = role !== undefined && can(role, "sale.create");
  const stocks = self && business !== null && can(business.role, "stock.view");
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
          tabBarStyle: s.bar,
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
    borderTopWidth: 0,
    backgroundColor: color.surface,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 12,
  },
  label: { fontFamily: "Poppins-600", fontSize: 11 },
  sell: {
    width: 52,
    height: 52,
    marginTop: -18,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
    elevation: 4,
  },
});
