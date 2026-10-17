import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { ScreenHeader } from "@/src/components/ui/header";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

// Honest list of what GST support really exists. Keep this in step with the code: only tested features go under "available".
const AVAILABLE = ["gstin", "tax_invoice", "rates", "incl", "bos", "words", "report", "export", "cancel", "backup", "multi", "activity"];
const BASIC = ["pos", "numbering", "quick", "purchase", "pdf", "liability", "gstr1", "filing", "validation"];
const FUTURE = ["demo", "credit", "returns", "fy", "supplier_gstin", "purchase_inv", "itc", "return_mgmt", "portal", "einv", "irn", "eway", "multi_gstin"];

export default function GstScope() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const Group = ({ title, color, keys, prefix, mark }: { title: string; color: string; keys: string[]; prefix: string; mark: string }) => (
    <View style={styles.card}>
      <View style={styles.head}><View style={[styles.dot, { backgroundColor: color }]} /><AppText style={styles.title}>{title}</AppText></View>
      {keys.map((k) => (
        <View key={k} style={styles.item}><AppText style={[styles.mark, { color }]}>{mark}</AppText><AppText style={styles.text}>{t(`gstscope.${prefix}_${k}`)}</AppText></View>
      ))}
    </View>
  );
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("gstscope.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}>
        <AppText style={styles.muted}>{t("gstscope.intro")}</AppText>
        <Group title={t("gstscope.available")} color={colors.success} keys={AVAILABLE} prefix="i" mark="✓" />
        <Group title={t("gstscope.basic")} color={colors.warning} keys={BASIC} prefix="b" mark="~" />
        <Group title={t("gstscope.future")} color={colors.muted} keys={FUTURE} prefix="f" mark="✕" />
        <View style={styles.epic}><AppText style={styles.epicText}>{t("gstscope.epic")}</AppText></View>
        <AppText style={styles.muted}>{t("gstscope.disclaimer")}</AppText>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.md },
  muted: { fontSize: 13, color: colors.muted },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  item: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  mark: { width: 18, fontWeight: "800", fontSize: 15 },
  text: { flex: 1, fontSize: 14, color: colors.onSurface },
  epic: { backgroundColor: "#EEF2FF", borderRadius: radius.md, padding: spacing.lg },
  epicText: { color: "#3730A3", fontSize: 13, fontWeight: "700", lineHeight: 19 },
}));
