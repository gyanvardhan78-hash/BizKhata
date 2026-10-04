import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Icon } from "@/src/components/ui/icon";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, shadow1, spacing } from "@/src/theme";

const HERO = "https://images.unsplash.com/photo-1658314756218-72907d818aa7?crop=entropy&cs=srgb&fm=jpg&q=85&w=1080";

export default function Login() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t, lang, setLang } = useI18n();
  const { signIn } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const onGoogle = async () => {
    setLoading(true);
    try {
      await signIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <Image source={{ uri: HERO }} style={styles.heroImg} contentFit="cover" />
        <LinearGradient colors={["rgba(15,23,42,0.1)", "rgba(15,23,42,0.85)"]} style={styles.scrim} />
        <View style={[styles.langToggle, { top: insets.top + spacing.md }]}>
          <Pressable
            testID="login-lang-toggle"
            onPress={() => setLang(lang === "en" ? "hi" : "en")}
            style={styles.langPill}
          >
            <Icon name="language" size={16} color="#FFFFFF" />
            <AppText style={styles.langText}>{lang === "en" ? "हिंदी" : "English"}</AppText>
          </Pressable>
        </View>
        <View style={styles.heroText}>
          <AppText style={styles.brand}>{t("common.appName")}</AppText>
          <AppText style={styles.tagline}>{t("login.tagline")}</AppText>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <Button
          label={t("login.continue_google")}
          icon="logo-google"
          onPress={onGoogle}
          loading={loading}
          testID="google-signin-button"
        />
        <View style={styles.legalRow}>
          <AppText style={styles.legalText}>{t("login.by_continuing")} </AppText>
          <Pressable onPress={() => router.push("/legal?tab=privacy")} testID="login-privacy-link">
            <AppText style={styles.legalLink}>{t("login.privacy")}</AppText>
          </Pressable>
          <AppText style={styles.legalText}> {t("login.and")} </AppText>
          <Pressable onPress={() => router.push("/legal?tab=terms")} testID="login-terms-link">
            <AppText style={styles.legalLink}>{t("login.terms")}</AppText>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  hero: { height: "58%", width: "100%", justifyContent: "flex-end" },
  heroImg: { ...StyleAbsolute() },
  scrim: { ...StyleAbsolute() },
  langToggle: { position: "absolute", right: spacing.lg },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  langText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  heroText: { padding: spacing.xl, gap: spacing.xs },
  brand: { color: "#FFFFFF", fontSize: 40, fontWeight: "800" },
  tagline: { color: "#E2E8F0", fontSize: 18, fontWeight: "600" },
  body: {
    padding: spacing.xl,
    gap: spacing.lg,
    flexGrow: 1,
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
    ...shadow1,
  },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center" },
  legalText: { color: colors.muted, fontSize: 13 },
  legalLink: { color: colors.brandPrimary, fontSize: 13, fontWeight: "700" },
}));

function StyleAbsolute() {
  return { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };
}
