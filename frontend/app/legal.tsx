import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";

import { AppText } from "@/src/components/ui/text";
import { ScreenHeader } from "@/src/components/ui/header";
import { Chips } from "@/src/components/ui/chips";
import { useI18n } from "@/src/i18n";
import { makeStyles, spacing } from "@/src/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function Legal() {
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<string>(params.tab === "terms" ? "terms" : "privacy");

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("settings.legal")} showBack />
      <View style={styles.tabRow}>
        <Chips
          options={[
            { value: "privacy", label: t("legal.privacy_title") },
            { value: "terms", label: t("legal.terms_title") },
          ]}
          value={tab}
          onChange={setTab}
          testIDPrefix="legal-tab"
        />
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}>
        <AppText style={styles.h1}>{tab === "terms" ? t("legal.terms_title") : t("legal.privacy_title")}</AppText>
        <AppText style={styles.p}>{tab === "terms" ? t("legal.terms_body") : t("legal.privacy_body")}</AppText>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  tabRow: { paddingVertical: spacing.md },
  body: { padding: spacing.xl, gap: spacing.lg },
  h1: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  p: { fontSize: 16, lineHeight: 26, color: colors.onSurfaceSecondary },
}));
