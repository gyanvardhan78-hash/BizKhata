import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { ScreenHeader } from "@/src/components/ui/header";
import { DateFilterBar } from "@/src/components/date-filter";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { DateFilter } from "@/src/constants";
import { formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function CashFlow() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const [filter, setFilter] = useState<DateFilter>("month");
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const qs = `?filter=${filter}` + (filter === "custom" ? `&from=${from}&to=${to}` : "");
  const { data } = useQuery({ queryKey: ["cashflow", filter, from, to], queryFn: () => api<any>(`/cashflow${qs}`) });
  const netColor = (data?.net ?? 0) >= 0 ? colors.success : colors.error;
  const none = data && data.total_in === 0 && data.total_out === 0;

  const Row = ({ label, value, color }: { label: string; value: number; color?: string }) => (
    <View style={styles.line}>
      <AppText style={styles.label}>{label}</AppText>
      <AppText style={[styles.value, color ? { color } : null]}>{formatMoney(value)}</AppText>
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("cf.title")} showBack />
      <DateFilterBar filter={filter} from={from} to={to} onChange={(f, fr, tt) => { setFilter(f); setFrom(fr); setTo(tt); }} />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.hero} testID="cf-net">
          <AppText style={styles.muted}>{t("cf.net")}</AppText>
          <AppText style={[styles.heroValue, { color: netColor }]}>{formatMoney(data?.net ?? 0)}</AppText>
          <View style={styles.heroRow}>
            <View style={{ flex: 1 }}><AppText style={styles.muted}>{t("cf.in")}</AppText><AppText style={[styles.value, { color: colors.success }]}>{formatMoney(data?.total_in ?? 0)}</AppText></View>
            <View style={{ flex: 1 }}><AppText style={styles.muted}>{t("cf.out")}</AppText><AppText style={[styles.value, { color: colors.error }]}>{formatMoney(data?.total_out ?? 0)}</AppText></View>
          </View>
        </View>
        {none ? <AppText style={styles.muted}>{t("cf.nothing")}</AppText> : null}
        {data ? (
          <>
            <View style={styles.card}>
              <AppText style={styles.cardTitle}>{t("cf.in")}</AppText>
              <Row label={t("cf.sales_cash")} value={data.lines.sales} />
              <Row label={t("cf.udhaar_received")} value={data.lines.udhaar_received} />
            </View>
            <View style={styles.card}>
              <AppText style={styles.cardTitle}>{t("cf.out")}</AppText>
              <Row label={t("cf.expenses_paid")} value={data.lines.expenses} />
              <Row label={t("cf.supplier_paid")} value={data.lines.supplier_payments} />
            </View>
            <View style={styles.card}>
              <AppText style={styles.cardTitle}>{t("cf.by_mode")}</AppText>
              {(["cash", "upi", "card"] as const).map((m) => (
                <View key={m} style={{ gap: 2 }}>
                  <AppText style={styles.modeName}>{t(`payment.${m}`)}</AppText>
                  <View style={styles.line}>
                    <AppText style={styles.muted}>{t("cf.in")} {formatMoney(data.in_by_mode[m])}  ·  {t("cf.out")} {formatMoney(data.out_by_mode[m])}</AppText>
                    <AppText style={[styles.value, { color: data.net_by_mode[m] >= 0 ? colors.success : colors.error }]}>{formatMoney(data.net_by_mode[m])}</AppText>
                  </View>
                </View>
              ))}
            </View>
            <AppText style={styles.muted}>{t("cf.help")}</AppText>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  muted: { fontSize: 13, color: colors.muted },
  hero: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.sm, ...shadow1 },
  heroValue: { fontSize: 36, fontWeight: "800" },
  heroRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: colors.brandPrimary },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md },
  label: { fontSize: 14, color: colors.onSurface },
  value: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  modeName: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
}));
