import { useCallback, useEffect } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { syncDailyReminder } from "@/src/utils/reminders";
import { useGate } from "@/src/hooks/useGate";
import { usePerm } from "@/src/hooks/usePerm";
import { useToast } from "@/src/components/ui/toast";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { LanguageToggle } from "@/src/components/ui/header";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { formatDate, formatMoney } from "@/src/utils/format";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Dashboard = {
  today_sales: number;
  today_expenses: number;
  today_profit: number;
  udhaar_total?: number;
  udhaar_customers?: number;
  recent: any[];
  low_stock: any[];
  expiring: any[];
  expired: any[];
};

export default function Home() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { data: profile } = useProfile();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const { data, isLoading, refetch, isRefetching } = useQuery<Dashboard>({
    queryKey: ["dashboard"],
    queryFn: () => api<Dashboard>("/dashboard"),
  });

  const { data: alertsData, refetch: refetchAlerts } = useQuery<any>({
    queryKey: ["alerts"],
    queryFn: () => api<any>("/alerts"),
  });
  useEffect(() => {
    if (alertsData) syncDailyReminder(alertsData, t);
  }, [alertsData, t]);
  const bellCount = alertsData?.count ?? 0;
  // refresh the bell whenever the Home tab comes back into view
  useFocusEffect(
    useCallback(() => {
      refetchAlerts();
    }, [refetchAlerts]),
  );

  const canEdit = profile?.can_edit !== false;
  const trial = profile?.trial;
  const { gate } = useGate();
  const { isViewer } = usePerm();
  const toast = useToast();
  const planExpired = !!profile?.subscription?.expired;

  const guardAdd = useCallback(
    (path: string) => {
      if (!canEdit) {
        if (isViewer) toast.show(t("staff.view_only"), "error");
        else router.push("/trial-ended");
        return;
      }
      router.push(path as any);
    },
    [canEdit, router, isViewer, toast, t],
  );

  const profitColor = (data?.today_profit ?? 0) >= 0 ? colors.success : colors.error;
  const alertCount = (data?.low_stock.length ?? 0) + (data?.expiring.length ?? 0) + (data?.expired.length ?? 0);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <AppText style={styles.hello}>{t("home.hello")} 👋</AppText>
          <AppText style={styles.biz} numberOfLines={1}>
            {profile?.business?.name ?? t("common.appName")}
          </AppText>
        </View>
        <LanguageToggle />
        <Pressable onPress={() => router.push("/alerts")} testID="home-bell" hitSlop={8} style={styles.settingsBtn}>
          <Icon name={bellCount > 0 ? "notifications" : "notifications-outline"} size={24} color={bellCount > 0 ? colors.error : colors.onSurface} />
          {bellCount > 0 ? (
            <View style={styles.bellBadge}><AppText style={styles.bellBadgeText}>{bellCount > 9 ? "9+" : bellCount}</AppText></View>
          ) : null}
        </Pressable>
        <Pressable onPress={() => router.push("/settings")} testID="home-settings" hitSlop={8} style={styles.settingsBtn}>
          <Icon name="settings-outline" size={24} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomChrome + spacing.xl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        {/* Trial strip */}
        {trial && trial.plan === "trial" ? (
          trial.expired ? (
            <Pressable onPress={() => router.push("/trial-ended")} style={[styles.trialStrip, styles.trialEnded]} testID="trial-ended-strip">
              <Icon name="alert-circle" size={18} color={colors.onError} />
              <AppText style={styles.trialEndedText}>{t("trial.ended_badge")}</AppText>
              <Icon name="chevron-forward" size={18} color={colors.onError} />
            </Pressable>
          ) : (
            <Pressable onPress={() => router.push("/plans")} style={styles.trialStrip} testID="trial-days-strip">
              <Icon name="time-outline" size={18} color={colors.onBrandTertiary} />
              <AppText style={[styles.trialText, { flex: 1 }]}>
                {trial.days_left <= 1 ? t("home.trial_last_day") : t("home.trial_days_left", { days: trial.days_left })}
              </AppText>
              <Icon name="chevron-forward" size={18} color={colors.onBrandTertiary} />
            </Pressable>
          )
        ) : null}

        {planExpired ? (
          <Pressable onPress={() => router.push("/plans")} style={[styles.trialStrip, styles.trialEnded]} testID="plan-expired-strip">
            <Icon name="alert-circle" size={18} color={colors.onError} />
            <AppText style={styles.trialEndedText}>{t("plans.plan_expired_badge")}</AppText>
            <Icon name="chevron-forward" size={18} color={colors.onError} />
          </Pressable>
        ) : null}

        {/* Summary cards */}
        <View style={styles.cardRow}>
          <SummaryCard label={t("home.todays_sales")} value={formatMoney(data?.today_sales ?? 0)} icon="cart" tint={colors.brandPrimary} loading={isLoading} />
          <SummaryCard label={t("home.todays_expenses")} value={formatMoney(data?.today_expenses ?? 0)} icon="wallet" tint={colors.warning} loading={isLoading} />
        </View>
        <View style={[styles.profitCard, { borderColor: profitColor }]} testID="home-profit-card">
          <View>
            <AppText style={styles.profitLabel}>{t("home.todays_profit")}</AppText>
            <AppText style={[styles.profitValue, { color: profitColor }]}>{formatMoney(data?.today_profit ?? 0)}</AppText>
          </View>
          <View style={[styles.profitIcon, { backgroundColor: profitColor }]}>
            <Icon name={(data?.today_profit ?? 0) >= 0 ? "trending-up" : "trending-down"} size={26} color="#FFFFFF" />
          </View>
        </View>

        {/* Actions */}
        <View style={styles.actionRow}>
          <ActionButton label={t("home.add_sale")} icon="add-circle" onPress={() => guardAdd("/sale-form")} testID="home-add-sale" primary />
          <ActionButton label={t("home.add_expense")} icon="remove-circle" onPress={() => guardAdd("/expense-form")} testID="home-add-expense" />
        </View>
        <View style={styles.actionRow}>
          <ActionButton label={t("home_extra.new_bill")} icon="receipt" onPress={() => gate("bills", () => guardAdd("/bill-form"))} testID="home-new-bill" />
          <ActionButton label={t("home_extra.udhaar")} icon="people" onPress={() => gate("udhaar", () => router.push("/customers"))} testID="home-udhaar" />
        </View>
        {(data?.udhaar_total ?? 0) > 0 ? (
          <Pressable onPress={() => router.push("/customers")} style={styles.udhaarStrip} testID="home-udhaar-strip">
            <Icon name="people" size={20} color={colors.error} />
            <View style={{ flex: 1 }}>
              <AppText style={styles.udhaarLabel}>{t("udhaar.pending_on_home")}</AppText>
              <AppText style={styles.udhaarValue}>{formatMoney(data?.udhaar_total ?? 0)}</AppText>
            </View>
            <AppText style={styles.udhaarPeople}>{t("udhaar.people_n", { n: data?.udhaar_customers ?? 0 })}</AppText>
            <Icon name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.push("/(tabs)/stock")} style={styles.stockBtn} testID="home-stock">
          <Icon name="cube" size={22} color={colors.brandPrimary} />
          <AppText style={styles.stockText}>{t("home.stock")}</AppText>
          <Icon name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        {/* Alerts */}
        {alertCount > 0 ? (
          <Pressable onPress={() => router.push("/(tabs)/stock")} style={styles.alertStrip} testID="home-alerts">
            <Icon name="warning" size={20} color={colors.warning} />
            <View style={{ flex: 1 }}>
              {data!.expired.length > 0 ? <AppText style={styles.alertText}>{t("home.expired_n", { n: data!.expired.length })}</AppText> : null}
              {data!.expiring.length > 0 ? <AppText style={styles.alertText}>{t("home.expiring_n", { n: data!.expiring.length })}</AppText> : null}
              {data!.low_stock.length > 0 ? <AppText style={styles.alertText}>{t("home.low_stock_n", { n: data!.low_stock.length })}</AppText> : null}
            </View>
            <Icon name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ) : null}

        {/* Recent */}
        <View style={styles.recentHead}>
          <AppText style={styles.sectionTitle}>{t("home.recent")}</AppText>
        </View>
        {data && data.recent.length > 0 ? (
          <View style={styles.recentList}>
            {data.recent.map((r) => (
              <RecentRow key={r.id} row={r} />
            ))}
          </View>
        ) : (
          <View style={styles.emptyRecent}>
            <AppText style={styles.emptyRecentText}>{t("home.no_recent")}</AppText>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function SummaryCard({ label, value, icon, tint, loading }: { label: string; value: string; icon: any; tint: string; loading?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.summaryCard}>
      <View style={[styles.summaryIcon, { backgroundColor: tint }]}>
        <Icon name={icon} size={18} color="#FFFFFF" />
      </View>
      <AppText style={styles.summaryLabel} numberOfLines={1}>
        {label}
      </AppText>
      <AppText style={styles.summaryValue} numberOfLines={1}>
        {loading ? "…" : value}
      </AppText>
    </View>
  );
}

function ActionButton({ label, icon, onPress, testID, primary }: { label: string; icon: any; onPress: () => void; testID: string; primary?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} testID={testID} style={[styles.actionBtn, primary ? styles.actionPrimary : styles.actionSecondary]}>
      <Icon name={icon} size={28} color={primary ? colors.onBrandPrimary : colors.brandPrimary} />
      <AppText style={[styles.actionLabel, { color: primary ? colors.onBrandPrimary : colors.brandPrimary }]}>{label}</AppText>
    </Pressable>
  );
}

function RecentRow({ row }: { row: any }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useI18n();
  const isSale = row.kind === "sale";
  return (
    <View style={styles.recentRow}>
      <View style={[styles.recentIcon, { backgroundColor: isSale ? colors.success : colors.warning }]}>
        <Icon name={isSale ? "arrow-down" : "arrow-up"} size={16} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1 }}>
        <AppText style={styles.recentTitle} numberOfLines={1}>
          {isSale ? row.product_name || t("nav.sales") : t(`categories.${row.category}`) !== `categories.${row.category}` ? t(`categories.${row.category}`) : row.category}
        </AppText>
        <AppText style={styles.recentDate}>{formatDate(row.date)}</AppText>
      </View>
      <AppText style={[styles.recentAmount, { color: isSale ? colors.success : colors.error }]}>
        {isSale ? "+" : "-"}
        {formatMoney(row.amount)}
      </AppText>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  hello: { fontSize: 14, color: colors.muted, fontWeight: "600" },
  biz: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  settingsBtn: { padding: spacing.xs },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  trialStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  trialText: { color: colors.onBrandTertiary, fontWeight: "700", fontSize: 14, flex: 1 },
  trialEnded: { backgroundColor: colors.error },
  trialEndedText: { color: colors.onError, fontWeight: "800", fontSize: 15, flex: 1 },
  cardRow: { flexDirection: "row", gap: spacing.md },
  summaryCard: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadow1,
  },
  summaryIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  summaryLabel: { fontSize: 13, color: colors.muted, fontWeight: "600" },
  summaryValue: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  profitCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderLeftWidth: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    ...shadow1,
  },
  profitLabel: { fontSize: 14, color: colors.muted, fontWeight: "600" },
  profitValue: { fontSize: 30, fontWeight: "800", marginTop: spacing.xs },
  profitIcon: { width: 48, height: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  actionRow: { flexDirection: "row", gap: spacing.md },
  actionBtn: {
    flex: 1,
    minHeight: 92,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
  },
  actionPrimary: { backgroundColor: colors.brandPrimary, ...shadow1 },
  actionSecondary: { backgroundColor: colors.brandSecondary },
  actionLabel: { fontSize: 16, fontWeight: "800" },
  stockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.lg,
    ...shadow1,
  },
  bellBadge: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.error, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  bellBadgeText: { color: colors.onError, fontSize: 11, fontWeight: "800" },
  udhaarStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: "#FEE2E2",
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  udhaarLabel: { color: "#991B1B", fontSize: 13, fontWeight: "700" },
  udhaarValue: { color: "#991B1B", fontSize: 20, fontWeight: "800" },
  udhaarPeople: { color: "#991B1B", fontSize: 13, fontWeight: "700" },
  stockText: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.onSurface },
  alertStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: "#FEF3C7",
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  alertText: { color: "#92400E", fontWeight: "700", fontSize: 14 },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  recentList: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, ...shadow1 },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  recentIcon: { width: 32, height: 32, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  recentTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  recentDate: { fontSize: 13, color: colors.muted, marginTop: 2 },
  recentAmount: { fontSize: 16, fontWeight: "800" },
  emptyRecent: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, alignItems: "center" },
  emptyRecentText: { color: colors.muted, fontSize: 15, textAlign: "center" },
}));
