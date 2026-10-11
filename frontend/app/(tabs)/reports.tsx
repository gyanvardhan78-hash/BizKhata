import "@/src/polyfill-platform";
import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { LineChart, PieChart } from "react-native-gifted-charts";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { useGate } from "@/src/hooks/useGate";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { DateFilterBar } from "@/src/components/date-filter";
import { EmptyState } from "@/src/components/ui/empty";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { DateFilter } from "@/src/constants";
import { formatMoney, todayISO } from "@/src/utils/format";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

const PIE_COLORS = ["#2563EB", "#16A34A", "#D97706", "#DC2626", "#0284C7", "#7C3AED", "#DB2777", "#059669"];

export default function Reports() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { has, gate } = useGate();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;
  const chartWidth = Math.min(width, 640) - spacing.lg * 2 - spacing.lg * 2;

  const [filter, setFilter] = useState<DateFilter>("month");
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());

  const qs = `?filter=${filter}` + (filter === "custom" ? `&from=${from}&to=${to}` : "");
  const { data, isLoading } = useQuery({
    queryKey: ["reports", filter, from, to],
    queryFn: () => api<any>(`/reports${qs}`),
  });

  const net = data?.net_profit ?? 0;
  const netColor = net >= 0 ? colors.success : colors.error;
  const hasData = data && (data.total_sales > 0 || data.total_expenses > 0);

  const catLabel = (c: string) => {
    const key = `categories.${c}`;
    const label = t(key);
    return label === key ? c : label;
  };

  const lineSales = (data?.timeseries ?? []).map((p: any) => ({ value: p.sales, label: p.date.slice(8) }));
  const lineExpenses = (data?.timeseries ?? []).map((p: any) => ({ value: p.expenses }));
  const pieData = (data?.category_breakdown ?? []).map((c: any, i: number) => ({
    value: c.amount,
    color: PIE_COLORS[i % PIE_COLORS.length],
    label: catLabel(c.category),
  }));

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("reports.title")} showLang />
      <DateFilterBar
        filter={filter}
        from={from}
        to={to}
        onChange={(f, fr, tt) => {
          setFilter(f);
          setFrom(fr);
          setTo(tt);
        }}
      />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomChrome + spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Shortcuts */}
        {[
          { icon: "calendar-outline", title: t("mr.tab_card"), sub: t("mr.tab_card_sub"), to: "/monthly-report", id: "reports-link-monthly", feature: "monthly_reports" },
          { icon: "swap-vertical-outline", title: t("mr.cash_card"), sub: t("mr.cash_card_sub"), to: "/cashflow", id: "reports-link-cashflow", feature: "cashflow" },
          { icon: "storefront-outline", title: t("mr.suppliers_card"), sub: t("mr.suppliers_card_sub"), to: "/suppliers", id: "reports-link-suppliers", feature: "suppliers" },
          { icon: "receipt-outline", title: t("gst.report_title"), sub: t("gst.report_card_sub"), to: "/gst-report", id: "reports-link-gst", feature: "gst" },
          { icon: "wallet-outline", title: t("budget.title"), sub: t("budget.card_sub"), to: "/budget", id: "reports-link-budget", feature: "budgeting" },
          { icon: "notifications-outline", title: t("mr.alerts_card"), sub: t("mr.alerts_card_sub"), to: "/alerts", id: "reports-link-alerts" },
        ].map((c) => (
          <Pressable key={c.id} style={styles.linkCard} onPress={() => (c.feature ? gate(c.feature, () => router.push(c.to as any)) : router.push(c.to as any))} testID={c.id}>
            <View style={styles.linkIcon}><Icon name={c.icon as any} size={22} color={colors.brandPrimary} /></View>
            <View style={{ flex: 1 }}>
              <AppText style={styles.linkTitle}>{c.title}</AppText>
              <AppText style={styles.linkSub}>{c.sub}</AppText>
            </View>
            <Icon name={(c as any).feature && !has((c as any).feature) ? "lock-closed" : "chevron-forward"} size={18} color={colors.muted} />
          </Pressable>
        ))}

        {/* Net profit hero */}
        <View style={[styles.netCard, { borderColor: netColor }]} testID="reports-net-card">
          <AppText style={styles.netLabel}>{t("reports.net_profit")}</AppText>
          <AppText style={[styles.netValue, { color: netColor }]}>{formatMoney(net)}</AppText>
          <AppText style={styles.netMargin}>
            {t("reports.margin")}: {data?.margin ?? 0}%
          </AppText>
        </View>

        <View style={styles.twoCards}>
          <View style={styles.miniCard}>
            <AppText style={styles.miniLabel}>{t("reports.total_sales")}</AppText>
            <AppText style={[styles.miniValue, { color: colors.success }]}>{formatMoney(data?.total_sales ?? 0)}</AppText>
          </View>
          <View style={styles.miniCard}>
            <AppText style={styles.miniLabel}>{t("reports.total_expenses")}</AppText>
            <AppText style={[styles.miniValue, { color: colors.error }]}>{formatMoney(data?.total_expenses ?? 0)}</AppText>
          </View>
        </View>

        {!hasData && !isLoading ? (
          <EmptyState icon="stats-chart-outline" title={t("reports.empty")} subtitle={t("reports.empty_sub")} testID="reports-empty" />
        ) : null}

        {hasData && lineSales.length > 0 ? (
          <View style={styles.chartCard}>
            <AppText style={styles.chartTitle}>{t("reports.sales_vs_expenses")}</AppText>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: colors.brandPrimary }]} />
                <AppText style={styles.legendText}>{t("reports.legend_sales")}</AppText>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: colors.warning }]} />
                <AppText style={styles.legendText}>{t("reports.legend_expenses")}</AppText>
              </View>
            </View>
            <LineChart
              data={lineSales}
              data2={lineExpenses}
              color1={colors.brandPrimary}
              color2={colors.warning}
              thickness={3}
              // Data-point circles pass an unsupported `onPressOut` prop to react-native-svg on web
              // (red console error). Hiding them removes the error; the line itself is unchanged.
              hideDataPoints
              disableScroll
              curved
              areaChart
              startFillColor1={colors.brandPrimary}
              startFillColor2={colors.warning}
              startOpacity={0.18}
              endOpacity={0.02}
              width={chartWidth}
              height={190}
              initialSpacing={10}
              yAxisTextStyle={{ color: colors.muted, fontSize: 10 }}
              xAxisLabelTextStyle={{ color: colors.muted, fontSize: 9 }}
              yAxisColor={colors.border}
              xAxisColor={colors.border}
              rulesColor={colors.divider}
              noOfSections={4}
            />
          </View>
        ) : null}

        {hasData && pieData.length > 0 ? (
          <View style={styles.chartCard}>
            <AppText style={styles.chartTitle}>{t("reports.by_category")}</AppText>
            <View style={styles.pieWrap}>
              <PieChart data={pieData} donut radius={90} innerRadius={55} innerCircleColor={colors.surfaceSecondary} />
              <View style={styles.pieLegend}>
                {pieData.map((p: any) => (
                  <View key={p.label} style={styles.legendItem}>
                    <View style={[styles.dot, { backgroundColor: p.color }]} />
                    <AppText style={styles.legendText} numberOfLines={1}>
                      {p.label} · {formatMoney(p.value)}
                    </AppText>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  linkCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, ...shadow1 },
  linkIcon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.brandSecondary, alignItems: "center", justifyContent: "center" },
  linkTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  linkSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  netCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: "center",
    borderWidth: 2,
    ...shadow1,
  },
  netLabel: { fontSize: 15, color: colors.muted, fontWeight: "700" },
  netValue: { fontSize: 36, fontWeight: "800", marginVertical: spacing.xs },
  netMargin: { fontSize: 14, color: colors.muted, fontWeight: "600" },
  twoCards: { flexDirection: "row", gap: spacing.md },
  miniCard: { flex: 1, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, gap: spacing.xs, ...shadow1 },
  miniLabel: { fontSize: 13, color: colors.muted, fontWeight: "600" },
  miniValue: { fontSize: 19, fontWeight: "800" },
  chartCard: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, ...shadow1 },
  chartTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  legendRow: { flexDirection: "row", gap: spacing.lg },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs, maxWidth: "100%" },
  dot: { width: 12, height: 12, borderRadius: 6 },
  legendText: { fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "600", flexShrink: 1 },
  pieWrap: { alignItems: "center", gap: spacing.lg },
  pieLegend: { gap: spacing.sm, alignSelf: "stretch" },
}));
