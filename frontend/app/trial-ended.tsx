import { View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Icon } from "@/src/components/ui/icon";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, spacing, useTheme } from "@/src/theme";

export default function TrialEnded() {
  const styles = useStyles();
  const { t } = useI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { data: profile } = useProfile();
  const planEnded = !!profile?.subscription?.expired;

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Icon name="time-outline" size={56} color={colors.warning} />
        </View>
        <AppText style={styles.title}>{planEnded ? t("plans.renew_title") : t("trial.ended_title")}</AppText>
        <AppText style={styles.msg}>{planEnded ? t("plans.renew_msg") : t("trial.ended_msg")}</AppText>
      </View>
      <View style={styles.footer}>
        <Button label={t("plans.view_plans")} icon="card-outline" onPress={() => router.replace("/plans")} testID="trial-view-plans" />
        <Button label={t("trial.view_data")} variant="secondary" icon="eye-outline" onPress={() => router.replace("/(tabs)")} testID="trial-view-data" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface, justifyContent: "space-between" },
  content: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.lg },
  iconCircle: {
    width: 110,
    height: 110,
    borderRadius: radius.pill,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 26, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  msg: { fontSize: 16, lineHeight: 24, color: colors.muted, textAlign: "center" },
  contactBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  contactText: { color: colors.onBrandTertiary, fontWeight: "700", fontSize: 15 },
  footer: { padding: spacing.lg },
}));
