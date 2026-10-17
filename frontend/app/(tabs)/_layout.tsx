import { Platform } from "react-native";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePerm } from "@/src/hooks/usePerm";

import { Icon } from "@/src/components/ui/icon";
import { useI18n } from "@/src/i18n";
import { usesNativeTabs } from "@/src/navigation";
import { useTheme } from "@/src/theme";

const ICONS: Record<string, React.ComponentProps<typeof Icon>["name"]> = {
  index: "home",
  sales: "cart",
  expenses: "wallet",
  stock: "cube",
  reports: "bar-chart",
};

export default function TabsLayout() {
  const { t, fontFamily } = useI18n();
  const { colors } = useTheme();
  const { canReports } = usePerm();
  const insets = useSafeAreaInsets();

  const labels: Record<string, string> = {
    index: t("nav.home"),
    sales: t("nav.sales"),
    expenses: t("nav.expenses"),
    stock: t("nav.stock"),
    reports: t("nav.reports"),
  };

  if (usesNativeTabs) {
    const { NativeTabs } = require("expo-router/unstable-native-tabs");
    const sf: Record<string, string> = {
      index: "house.fill",
      sales: "cart.fill",
      expenses: "creditcard.fill",
      stock: "shippingbox.fill",
      reports: "chart.bar.fill",
    };
    return (
      <NativeTabs>
        {(["index", "sales", "expenses", "stock", "reports"] as const).map((name) => (
          <NativeTabs.Trigger name={name} key={name}>
            <NativeTabs.Trigger.Icon sf={sf[name]} />
            <NativeTabs.Trigger.Label>{labels[name]}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surfaceSecondary,
          borderTopColor: colors.divider,
          ...(Platform.OS === "web"
            ? { height: 64 }
            : {
                // Lift the bar above Android's 3-button / gesture bar so labels are never cut off.
                height: 60 + insets.bottom,
                paddingBottom: insets.bottom + 6,
                paddingTop: 6,
              }),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontFamily, fontSize: 12, fontWeight: "600" },
      }}
    >
      {(["index", "sales", "expenses", "stock", "reports"] as const).map((name) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: labels[name],
            ...(name === "reports" && !canReports ? { href: null } : {}),
            tabBarIcon: ({ color, size }) => <Icon name={ICONS[name]} size={size ?? 24} color={color} />,
          }}
        />
      ))}
    </Tabs>
  );
}
