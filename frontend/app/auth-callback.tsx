import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/src/contexts/auth";
import { useTheme } from "@/src/theme";

// Google sends the browser back to dhanrakshak://auth-callback?code=... If Android hands that link to the
// app (instead of the browser window), this screen finishes the sign-in once and then leaves.
export default function AuthCallback() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { exchangeCode } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();

  useEffect(() => {
    let alive = true;
    (async () => {
      if (code) await exchangeCode(String(code)); // safe to call twice: the same code is exchanged only once
      if (alive) router.replace("/");
    })();
    return () => { alive = false; };
  }, [code, exchangeCode, router]);

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
      <ActivityIndicator size="large" color={colors.brandPrimary} />
    </View>
  );
}
