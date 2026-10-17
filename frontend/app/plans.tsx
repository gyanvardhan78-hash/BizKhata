import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { Chips } from "@/src/components/ui/chips";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { profileKey, useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type PlanKey = "basic" | "standard" | "pro";
const ORDER: PlanKey[] = ["basic", "standard", "pro"];
const RANK: Record<string, number> = { trial: 0, basic: 1, standard: 2, pro: 3 };

const featureLines = (plan: PlanKey, maxProducts: number, maxUsers: number, t: (k: string, p?: any) => string) => {
  const common = [
    t("plans.f_products", { n: maxProducts >= 100000 ? "∞" : maxProducts }),
    t("plans.f_users", { n: maxUsers }),
  ];
  if (plan === "basic") return [t("plans.f_sales"), t("plans.f_stock"), t("plans.f_dashboard"), ...common];
  if (plan === "standard") return [t("plans.includes_basic"), t("plans.f_bills"), t("plans.f_udhaar"), t("plans.f_cashflow"), t("plans.f_monthly"), ...common];
  return [t("plans.includes_standard"), t("plans.f_budget"), t("plans_extra.f_gst_basic"), t("plans_extra.f_backup_auto"), t("plans_extra.f_staff"), t("plans_extra.f_activity"), ...common];
};

export default function Plans() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { need } = useLocalSearchParams<{ need?: string }>();
  const { data: profile } = useProfile();
  const { data: pstatus } = useQuery({ queryKey: ["payments-status"], queryFn: () => api<{ configured: boolean; mode: string | null }>("/payments/status") });

  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const sub = profile?.subscription;
  const current = profile?.plan ?? "trial";
  const prices = profile?.plan_prices ?? { basic: 99, standard: 199, pro: 399 };
  const buyable = profile?.purchasable_plans ?? ["basic", "standard"];
  const monthOptions = profile?.month_options ?? [1, 3, 12];
  const cfg = profile?.plans_config ?? {};

  // Ask the server whether the payment went through (it double-checks with Razorpay itself).
  const confirm = async (id: string) => {
    setBusy("check");
    setMessage({ ok: true, text: t("plans.checking") });
    try {
      for (let i = 0; i < 6; i++) {
        const res = await api<{ status: string; plan: string }>(`/payments/${id}/status`);
        if (res.status === "paid") {
          await qc.invalidateQueries({ queryKey: profileKey });
          if (!alive.current) return;
          setPendingId(null);
          setMessage({ ok: true, text: t("plans.success", { plan: cfg[res.plan]?.label ?? res.plan }) });
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (alive.current) setMessage({ ok: false, text: t("plans.pending") });
    } catch {
      if (alive.current) setMessage({ ok: false, text: t("plans.pending") });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const pay = async (plan: PlanKey) => {
    setBusy(plan);
    setMessage(null);
    try {
      setMessage({ ok: true, text: t("plans.opening") });
      const res = await api<{ payment_id: string; short_url: string }>("/payments/create-link", { method: "POST", body: { plan, months } });
      setPendingId(res.payment_id);
      await WebBrowser.openAuthSessionAsync(res.short_url, Linking.createURL("payment-result"));
      await confirm(res.payment_id);
    } catch (e: any) {
      const d = String(e?.detail ?? "");
      setMessage({ ok: false, text: d.includes("payments_not_configured") ? t("plans.not_configured") : t("plans.failed") });
      toast.show(d.includes("payments_not_configured") ? t("plans.not_configured") : t("plans.failed"), "error");
    } finally {
      setBusy(null);
    }
  };

  const statusLine = () => {
    if (!sub) return "";
    if (sub.paid && sub.expired) return t("plans.expired_on", { date: formatDate(String(sub.plan_end).slice(0, 10)) });
    if (sub.paid && sub.plan_end) return t("plans.active_until", { date: formatDate(String(sub.plan_end).slice(0, 10)) });
    if (sub.paid) return t("plans.manual");
    if (profile?.trial?.expired) return t("plans.trial_ended");
    return t("plans.trial_left", { days: profile?.trial?.days_left ?? 0 });
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("plans.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {need ? (
          <View style={styles.needBox} testID="plans-need">
            <Icon name="lock-closed" size={20} color={colors.warning} />
            <AppText style={styles.needText}>{t("plans.locked_msg", { feature: t(`plans.feat_${need}`), plan: ["budgeting", "gst", "backup", "multi_user"].includes(String(need)) ? "Pro" : "Standard" })}</AppText>
          </View>
        ) : null}

        <View style={styles.statusCard}>
          <AppText style={styles.muted}>{t("plans.your_plan")}</AppText>
          <AppText style={styles.statusPlan}>{cfg[current]?.label ?? current}</AppText>
          <AppText style={[styles.statusLine, sub?.expired || profile?.trial?.expired ? { color: colors.error } : null]}>{statusLine()}</AppText>
        </View>

        {pstatus?.mode === "test" ? <AppText style={styles.testBanner}>{t("plans.test_mode")}</AppText> : null}

        <Chips
          options={monthOptions.map((m) => ({ value: String(m), label: t(`plans.month_${m}`) }))}
          value={String(months)}
          onChange={(v) => setMonths(parseInt(v, 10))}
          wrap
          testIDPrefix="plans-months"
        />

        {ORDER.map((plan) => {
          const info = cfg[plan] ?? {};
          const price = prices[plan] ?? 0;
          const isCurrent = current === plan && !(sub?.expired);
          const canBuy = buyable.includes(plan);
          const same = current === plan;
          const label = same ? t("plans.renew", { amount: formatMoney(price * months) }) : RANK[plan] > (RANK[current] ?? 0) && sub?.paid ? t("plans.upgrade", { amount: formatMoney(price * months) }) : t("plans.pay", { amount: formatMoney(price * months) });
          return (
            <View key={plan} style={[styles.card, plan === "standard" && styles.cardHot, isCurrent && { borderColor: colors.success }]} testID={`plan-card-${plan}`}>
              <View style={styles.cardTop}>
                <AppText style={styles.planName}>{info.label ?? plan}</AppText>
                {isCurrent ? <AppText style={styles.badge}>{t("plans.current")}</AppText> : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4 }}>
                <AppText style={styles.price}>{formatMoney(price)}</AppText>
                <AppText style={styles.muted}>{t("plans.per_month")}</AppText>
              </View>
              {featureLines(plan, info.max_products ?? 0, info.max_users ?? 1, t).map((line, i) => (
                <View key={i} style={styles.featRow}>
                  <Icon name={line.endsWith(":") ? "add-circle-outline" : "checkmark-circle"} size={18} color={colors.success} />
                  <AppText style={styles.featText}>{line}</AppText>
                </View>
              ))}
              {canBuy ? (
                <Button label={label} onPress={() => pay(plan)} loading={busy === plan} disabled={!!busy || !pstatus?.configured} testID={`plan-pay-${plan}`} />
              ) : (
                <Button label={t("plans.coming_soon")} variant="secondary" disabled testID={`plan-soon-${plan}`} />
              )}
            </View>
          );
        })}

        <View style={styles.epicCard} testID="plan-card-epic">
          <View style={styles.cardTop}><AppText style={styles.planName}>{t("plans_extra.epic")}</AppText><AppText style={styles.epicBadge}>{t("plans_extra.epic_badge")}</AppText></View>
          <AppText style={styles.epicText}>{t("plans_extra.epic_text")}</AppText>
          <Pressable onPress={() => router.push("/gst-scope")} testID="plans-gst-scope"><AppText style={styles.epicLink}>{t("gstscope.link")}</AppText></Pressable>
        </View>

        {pstatus && !pstatus.configured ? <AppText style={styles.warn}>{t("plans.not_configured")}</AppText> : null}
        {message ? <AppText style={[styles.msg, { color: message.ok ? colors.success : colors.error }]} testID="plans-message">{message.text}</AppText> : null}
        {pendingId && !busy ? <Button label={t("plans.check_again")} variant="secondary" onPress={() => confirm(pendingId)} testID="plans-check" /> : null}
        <AppText style={styles.muted}>{t("plans.secure")}</AppText>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  muted: { fontSize: 13, color: colors.muted },
  needBox: { flexDirection: "row", gap: spacing.md, alignItems: "center", backgroundColor: "#FEF3C7", borderRadius: radius.md, padding: spacing.lg },
  needText: { flex: 1, color: "#92400E", fontWeight: "700", fontSize: 14 },
  statusCard: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: 2, ...shadow1 },
  statusPlan: { fontSize: 28, fontWeight: "800", color: colors.brandPrimary },
  statusLine: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  testBanner: { backgroundColor: "#FEF3C7", color: "#92400E", fontWeight: "800", textAlign: "center", borderRadius: radius.md, padding: spacing.md },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.md, borderWidth: 2, borderColor: "transparent", ...shadow1 },
  cardHot: { borderColor: colors.brandPrimary },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  planName: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  badge: { backgroundColor: colors.success, color: "#FFFFFF", fontSize: 12, fontWeight: "800", paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, overflow: "hidden" },
  price: { fontSize: 34, fontWeight: "800", color: colors.onSurface },
  featRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  featText: { flex: 1, fontSize: 14, color: colors.onSurface },
  epicCard: { backgroundColor: "#EEF2FF", borderRadius: radius.lg, padding: spacing.xl, gap: spacing.md },
  epicBadge: { color: "#3730A3", fontSize: 12, fontWeight: "800" },
  epicText: { color: "#3730A3", fontSize: 14, lineHeight: 20 },
  epicLink: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  warn: { color: colors.warning, fontWeight: "700", textAlign: "center" },
  msg: { fontSize: 15, fontWeight: "700", textAlign: "center" },
}));
