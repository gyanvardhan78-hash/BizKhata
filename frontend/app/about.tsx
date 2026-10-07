import { Linking, Pressable, ScrollView, View } from "react-native";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { BUILD_LABEL } from "@/src/buildInfo";
import { DEVELOPER_NAME, SUPPORT_EMAIL } from "@/src/config";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function About() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const version = Constants.expoConfig?.version ?? "1.0";

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("about.title")} showBack />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]} showsVerticalScrollIndicator={false}>
        <View style={styles.logo}><AppText style={styles.rupee}>₹</AppText></View>
        <AppText style={styles.app}>{t("common.appName")}</AppText>
        <AppText style={styles.tagline}>{t("about.tagline")}</AppText>

        <View style={styles.card} testID="about-developer">
          <AppText style={styles.label}>{t("about.developed_by")}</AppText>
          <AppText style={styles.dev}>{DEVELOPER_NAME}</AppText>
          <AppText style={styles.muted}>{t("about.role")}</AppText>
        </View>

        <View style={styles.card}>
          <View style={styles.row}><AppText style={styles.muted}>{t("about.version")}</AppText><AppText style={styles.val}>{version}</AppText></View>
          <View style={styles.row}><AppText style={styles.muted}>{t("about.build")}</AppText><AppText style={styles.val}>{BUILD_LABEL.replace(/^.*build /, "")}</AppText></View>
        </View>

        <View style={styles.card}>
          <Pressable style={styles.link} onPress={() => router.push("/legal?tab=privacy")} testID="about-privacy">
            <Icon name="shield-checkmark-outline" size={20} color={colors.brandPrimary} /><AppText style={styles.linkText}>{t("settings.privacy_policy")}</AppText>
          </Pressable>
          <Pressable style={styles.link} onPress={() => router.push("/legal?tab=terms")} testID="about-terms">
            <Icon name="document-text-outline" size={20} color={colors.brandPrimary} /><AppText style={styles.linkText}>{t("settings.terms")}</AppText>
          </Pressable>
          {SUPPORT_EMAIL ? (
            <Pressable style={styles.link} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} testID="about-contact">
              <Icon name="mail-outline" size={20} color={colors.brandPrimary} /><AppText style={styles.linkText}>{t("about.contact")}</AppText>
            </Pressable>
          ) : null}
        </View>
        <AppText style={styles.muted}>{t("about.made_in")}</AppText>
        <AppText style={styles.muted}>{t("about.thanks", { app: t("common.appName") })}</AppText>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  body: { padding: spacing.xl, gap: spacing.lg, alignItems: "center" },
  logo: { width: 88, height: 88, borderRadius: 24, backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center" },
  rupee: { color: colors.onBrandPrimary, fontSize: 52, fontWeight: "800" },
  app: { fontSize: 28, fontWeight: "800", color: colors.onSurface },
  tagline: { fontSize: 15, color: colors.muted, textAlign: "center" },
  card: { alignSelf: "stretch", backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.sm, ...shadow1 },
  label: { fontSize: 13, color: colors.muted, fontWeight: "700" },
  dev: { fontSize: 24, fontWeight: "800", color: colors.brandPrimary },
  muted: { fontSize: 13, color: colors.muted, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between" },
  val: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  link: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  linkText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
}));
