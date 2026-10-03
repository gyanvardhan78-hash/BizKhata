import { ActivityIndicator, View } from "react-native";

import { useTheme } from "@/src/theme";

// Routing is handled by the gate in app/_layout.tsx; this is just the splash.
export default function Index() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator size="large" color={colors.brandPrimary} />
    </View>
  );
}
