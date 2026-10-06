import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { LanguageToggle } from "@/src/components/ui/header";
import { Button } from "@/src/components/ui/button";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function AdminHome() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { signOut } = useAuth();

  const { data, isRefetching, refetch } = useQuery<any>({
    queryKey: ["admin-stats"],
    queryFn: () => api("/admin/stats"),
  });

  const { data: rev } = useQuery<any>({ queryKey: ["admin-revenue"], queryFn: () => api("/admin/revenue") });

  const typeLabel = (ty: string) => {
    const k = `business_types.${ty}`;
    const l = t(k);
    return l === k ? ty : l;
  };
  const maxType = Math.max(1, ...((data?.by_type ?? []).map((x: any) => x.count)));

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={{ flex: 1 }}>
          <AppText style={styles.hello}>{t("admin.title")}</AppText>
          <AppText style={styles.subtitle}>{t("admin.overview")}</AppText>
        </View>
        <LanguageToggle />
        <Pressable onPress={signOut} testID="admin-logout" hitSlop={8} style={styles.iconBtn}>
          <Icon name="log-out-outline" size={24} color={colors.error} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      >
        <View style={styles.statRow}>
          <Stat label={t("admin.total_users")} value={data?.total_users ?? 0} icon="people" tint={colors.brandPrimary} />
          <Stat label={t("admin.active")} value={data?.active ?? 0} icon="pulse" tint={colors.success} />
          <Stat label={t("admin.inactive")} value={data?.inactive ?? 0} icon="moon" tint={colors.muted} />
        </View>
        <AppText style={styles.help}>{t("admin.active_help")}</AppText>

        {/* Signups */}
        <View style={styles.card}>
          <AppText style={styles.cardTitle}>{t("admin.signups")}</AppText>
          <View style={styles.statRow}>
            <MiniStat label={t("admin.today")} value={data?.signups?.today ?? 0} />
            <MiniStat label={t("admin.last_7")} value={data?.signups?.last_7 ?? 0} />
            <MiniStat label={t("admin.last_30")} value={data?.signups?.last_30 ?? 0} />
          </View>
        </View>

        {/* By business type */}
        <View style={styles.card}>
          <AppText style={styles.cardTitle}>{t("admin.by_type")}</AppText>
          {(data?.by_type ?? []).length === 0 ? (
            <AppText style={styles.muted}>{t("admin.no_users")}</AppText>
          ) : (
            (data?.by_type ?? []).map((row: any) => (
              <View key={row.type} style={styles.barRow}>
                <AppText style={styles.barLabel} numberOfLines={1}>
                  {typeLabel(row.type)}
                </AppText>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${(row.count / maxType) * 100}%` }]} />
                </View>
                <AppText style={styles.barValue}>{row.count}</AppText>
              </View>
            ))
          )}
        </View>

        {/* By plan */}
        <View style={styles.card}>
          <AppText style={styles.cardTitle}>{t("admin.by_plan")}</AppText>
          <View style={styles.planRow}>
            {(data?.by_plan ?? []).map((p: any) => (
              <View key={p.plan} style={styles.planChip}>
                <AppText style={styles.planName}>{p.plan.toUpperCase()}</AppText>
                <AppText style={styles.planCount}>{p.count}</AppText>
              </View>
            ))}
          </View>
        </View>

        {/* Revenue */}
        <View style={styles.card} testID="admin-revenue">
          <AppText style={styles.cardTitle}>{t("admin_rev.title")}</AppText>
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <View style={styles.miniStat}><AppText style={styles.statValue}>{formatMoney(rev?.revenue_this_month ?? 0)}</AppText><AppText style={styles.statLabel}>{t("admin_rev.this_month")}</AppText></View>
            <View style={styles.miniStat}><AppText style={styles.statValue}>{formatMoney(rev?.revenue_all_time ?? 0)}</AppText><AppText style={styles.statLabel}>{t("admin_rev.all_time")}</AppText></View>
          </View>
          <AppText style={styles.cardTitle}>{t("admin_rev.paid")}</AppText>
          <View style={styles.planRow}>
            {["basic", "standard", "pro"].map((k) => (
              <View key={k} style={styles.planChip}><AppText style={styles.planName}>{k.toUpperCase()}</AppText><AppText style={styles.planCount}>{rev?.active_by_plan?.[k] ?? 0}</AppText></View>
            ))}
          </View>
          {(rev?.test_payments_total ?? 0) > 0 ? <AppText style={styles.muted}>{t("admin_rev.test")}: {formatMoney(rev.test_payments_total)}</AppText> : null}
          {(rev?.expiring_soon ?? []).length > 0 ? (
            <>
              <AppText style={styles.cardTitle}>{t("admin_rev.expiring")}</AppText>
              {rev.expiring_soon.slice(0, 6).map((u: any, i: number) => (
                <View key={i} style={styles.trialRow}><AppText style={styles.trialName} numberOfLines={1}>{u.business}</AppText><AppText style={styles.trialDays}>{String(u.plan).toUpperCase()}</AppText></View>
              ))}
            </>
          ) : null}
          {(rev?.recent ?? []).length === 0 ? <AppText style={styles.muted}>{t("admin_rev.none")}</AppText> : (
            <>
              <AppText style={styles.cardTitle}>{t("admin_rev.recent")}</AppText>
              {rev.recent.slice(0, 5).map((p: any, i: number) => (
                <View key={i} style={styles.trialRow}><AppText style={styles.trialName}>{String(p.plan).toUpperCase()} · {p.months}m{p.mode === "test" ? " (test)" : ""}</AppText><AppText style={styles.trialDays}>{formatMoney(p.amount)}</AppText></View>
              ))}
            </>
          )}
        </View>

        {/* Trial users */}
        <View style={styles.card}>
          <AppText style={styles.cardTitle}>{t("admin.trial_users")}</AppText>
          {(data?.trial_users ?? []).length === 0 ? (
            <AppText style={styles.muted}>{t("admin.no_users")}</AppText>
          ) : (
            (data?.trial_users ?? []).slice(0, 8).map((u: any, i: number) => (
              <View key={i} style={styles.trialRow}>
                <AppText style={styles.trialName} numberOfLines={1}>
                  {u.name}
                </AppText>
                <AppText style={[styles.trialDays, { color: u.expired ? colors.error : colors.success }]}>
                  {u.expired ? t("admin.expired") : t("admin.days_left_n", { n: u.days_left })}
                </AppText>
              </View>
            ))
          )}
        </View>

        <Button label={t("admin.users")} icon="list" onPress={() => router.push("/admin/users")} testID="admin-view-users" />
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, icon, tint }: { label: string; value: number; icon: any; tint: string }) {
  const styles = useStyles();
  return (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: tint }]}>
        <Icon name={icon} size={18} color="#FFFFFF" />
      </View>
      <AppText style={styles.statValue}>{value}</AppText>
      <AppText style={styles.statLabel} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  const styles = useStyles();
  return (
    <View style={styles.miniStat}>
      <AppText style={styles.statValue}>{value}</AppText>
      <AppText style={styles.statLabel}>{label}</AppText>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  hello: { fontSize: 24, fontWeight: "800", color: colors.onSurface },
  subtitle: { fontSize: 14, color: colors.muted },
  iconBtn: { padding: spacing.xs },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  statRow: { flexDirection: "row", gap: spacing.md },
  statCard: { flex: 1, backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs, ...shadow1 },
  statIcon: { width: 32, height: 32, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  statValue: { fontSize: 24, fontWeight: "800", color: colors.onSurface },
  statLabel: { fontSize: 12, color: colors.muted, fontWeight: "600" },
  help: { fontSize: 12, color: colors.muted, marginTop: -spacing.sm, marginLeft: spacing.xs },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, ...shadow1 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  muted: { fontSize: 14, color: colors.muted },
  miniStat: { flex: 1, alignItems: "center", gap: spacing.xs },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  barLabel: { fontSize: 13, color: colors.onSurface, width: 110 },
  barTrack: { flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary, overflow: "hidden" },
  barFill: { height: 10, borderRadius: radius.pill, backgroundColor: colors.brandPrimary },
  barValue: { fontSize: 13, fontWeight: "700", color: colors.onSurface, width: 28, textAlign: "right" },
  planRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  planChip: { backgroundColor: colors.brandTertiary, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, alignItems: "center", minWidth: 80 },
  planName: { fontSize: 12, fontWeight: "800", color: colors.onBrandTertiary },
  planCount: { fontSize: 20, fontWeight: "800", color: colors.onBrandTertiary },
  trialRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  trialName: { fontSize: 14, color: colors.onSurface, flex: 1 },
  trialDays: { fontSize: 13, fontWeight: "700" },
}));
