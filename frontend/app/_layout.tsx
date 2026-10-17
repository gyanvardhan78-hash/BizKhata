import "@/src/polyfill-platform";
import { useEffect, useState } from "react";
import { ActivityIndicator, LogBox, View, Text } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { useFonts } from "expo-font";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import { I18nProvider, useI18n } from "@/src/i18n";
import { AuthProvider, useAuth } from "@/src/contexts/auth";
import { useIntroSeen } from "@/src/intro/seen";
import { LockGate } from "@/src/components/lock-gate";
import { ToastProvider } from "@/src/components/ui/toast";
import { ConfirmProvider } from "@/src/components/ui/confirm";
import { useProfile } from "@/src/hooks/useProfile";
import { useTheme } from "@/src/theme";

LogBox.ignoreAllLogs(true);

function Splash({ overlay }: { overlay?: boolean }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(id);
  }, []);
  const hint = t("common.wake_hint");
  return (
    <View
      style={[
        { flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
        overlay ? { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } : null,
      ]}
    >
      <ActivityIndicator size="large" color={colors.brandPrimary} />
      {slow ? (
        <Text style={{ marginTop: 18, paddingHorizontal: 32, textAlign: "center", color: colors.muted, fontSize: 14 }}>
          {hint.startsWith("common.") ? "Starting up the server. The first time can take up to a minute..." : hint}
        </Text>
      ) : null}
    </View>
  );
}

function RootNavigator() {
  const { user, loading } = useAuth();
  const { ready: i18nReady } = useI18n();
  const { setLang } = useI18n();
  const { data: profile, isLoading: profileLoading } = useProfile(!!user);
  const segments = useSegments();
  const router = useRouter();
  const introSeen = useIntroSeen();

  // Apply the user's saved language from their business profile on login.
  useEffect(() => {
    const lang = profile?.business?.language;
    if (lang === "en" || lang === "hi") setLang(lang);
  }, [profile?.business?.language, setLang]);

  useEffect(() => {
    if (loading || !i18nReady || introSeen === null) return;
    const group = segments[0] as string | undefined;

    if (!user) {
      // first launch, before anyone has logged in: play the intro once
      if (introSeen === false) {
        if (group !== "intro") router.replace("/intro");
        return;
      }
      const open = ["login", "legal", "auth-callback", "forgot-password", "about"];
      if (!group || !open.includes(group)) router.replace("/login");
      return;
    }
    if (profileLoading || !profile) return;

    if (profile.is_owner) {
      if (group !== "admin" && group !== "settings" && group !== "legal" && group !== "about") router.replace("/admin");
      return;
    }
    if (profile.needs_onboarding) {
      if (group !== "onboarding") router.replace("/onboarding");
      return;
    }
    // Onboarded customer: keep out of auth/onboarding screens.
    if (group === "login" || group === "onboarding" || group === "auth-callback" || group === "forgot-password" || group === undefined) {
      router.replace("/(tabs)");
    }
  }, [user, loading, i18nReady, introSeen, profile, profileLoading, segments, router]);

  // The loading screen is drawn ON TOP of the navigation. It used to replace the navigation, which rebuilt
  // it after login and left duplicate login screens behind (the "login twice" bug).
  const showSplash = loading || !i18nReady || introSeen === null || (!!user && profileLoading);

  return (
    <View style={{ flex: 1 }}>
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="sale-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="expense-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="product-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="bill-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="customer-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="payment-form" options={{ presentation: "modal" }} />
      <Stack.Screen name="supplier-entry" options={{ presentation: "modal" }} />
    </Stack>
    {showSplash ? <Splash overlay /> : null}
    <LockGate />
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    NotoSans: require("../assets/fonts/NotoSans.ttf"),
    NotoSansDevanagari: require("../assets/fonts/NotoSansDevanagari.ttf"),
    Ionicons: require("@react-native-vector-icons/ionicons/fonts/Ionicons.ttf"),
  });

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider>
            <KeyboardProvider>
              <I18nProvider>
                <AuthProvider>
                  <ToastProvider>
                    <ConfirmProvider>{fontsLoaded ? <RootNavigator /> : <Splash />}</ConfirmProvider>
                  </ToastProvider>
                </AuthProvider>
              </I18nProvider>
            </KeyboardProvider>
          </SafeAreaProvider>
        </GestureHandlerRootView>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
