import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { ConfirmBar } from "@/src/components/ui/confirm-bar";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { shareBase64File, XLSX_MIME } from "@/src/utils/fileShare";
import { monthTitle, shareMonthlyPdf } from "@/src/utils/reportPdf";
import { formatDate, formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

const shiftMonth = (m: string, delta: number) => {
  const d = new Date(Date.UTC(parseInt(m.slice(0, 4), 10), parseInt(m.slice(5), 10) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

function Line({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <AppText style={[styles.lineLabel, strong && { fontWeight: "800", color: undefined }]}>{label}</AppText>
      <AppText style={[styles.lineValue, strong && { fontSize: 17 }, color ? { color } : null]}>{value}</AppText>
    </View>
  );
}
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      <AppText style={styles.cardTitle}>{title}</AppText>
      {children}
    </View>
  );
}

export default function MonthlyReport() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const thisMonth = todayISO().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [confirm, setConfirm] = useState<"close" | "reopen" | null>(null);
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);

  const { data: r, isLoading } = useQuery({ queryKey: ["monthly", month], queryFn: () => api<any>(`/reports/monthly?month=${month}`) });

  const close = useMutation({
    mutationFn: () => api(`/reports/monthly/close?month=${month}`, { method: "POST" }),
    onSuccess: () => { setConfirm(null); qc.invalidateQueries({ queryKey: ["monthly", month] }); },
    onError: (e: any) => { setConfirm(null); toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"); },
  });
  const reopen = useMutation({
    mutationFn: () => api(`/reports/monthly/close?month=${month}`, { method: "DELETE" }),
    onSuccess: () => { setConfirm(null); qc.invalidateQueries({ queryKey: ["monthly", month] }); },
    onError: () => { setConfirm(null); toast.show(t("toast.error"), "error"); },
  });

  const doPdf = async () => {
    if (!r) return;
    setBusy("pdf");
    try { await shareMonthlyPdf(r, profile?.business?.name ?? "Dhan Ki Chori", t); } catch { toast.show(t("mr.export_failed"), "error"); } finally { setBusy(null); }
  };
  const doXlsx = async () => {
    setBusy("xlsx");
    try {
      const res = await api<{ filename: string; content_base64: string }>(`/reports/monthly/export?month=${month}`);
      await shareBase64File(res.filename, res.content_base64, XLSX_MIME);
    } catch { toast.show(t("mr.export_failed"), "error"); } finally { setBusy(null); }
  };

  const empty = r && r.sales.total === 0 && r.expenses.total === 0 && r.udhaar.pending_at_month_end === 0;
  const netColor = (r?.profit.net ?? 0) >= 0 ? colors.success : colors.error;
  const modeLabel = (m: string) => t(`payment.${m}`);
  const catLabel = (c: string) => { const k = `categories.${c}`; const l = t(k); return l === k ? c : l; };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("mr.title")} showBack />
      <View style={styles.monthBar}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} style={styles.arrow} testID="month-prev"><Icon name="chevron-back" size={24} color={colors.onSurface} /></Pressable>
        <View style={{ alignItems: "center" }}>
          <AppText style={styles.monthText} testID="month-label">{monthTitle(month, t)}</AppText>
          {r ? <AppText style={[styles.badge, { color: r.closed ? colors.success : colors.muted }]}>{r.closed ? `${t("mr.closed")} · ${formatDate(String(r.closed_at).slice(0, 10))}` : t("mr.live")}</AppText> : null}
        </View>
        <Pressable onPress={() => month < thisMonth && setMonth(shiftMonth(month, 1))} style={[styles.arrow, month >= thisMonth && { opacity: 0.3 }]} testID="month-next"><Icon name="chevron-forward" size={24} color={colors.onSurface} /></Pressable>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {isLoading ? <AppText style={styles.muted}>{t("common.loading")}</AppText> : null}
        {empty ? <AppText style={styles.muted}>{t("mr.nothing")}</AppText> : null}
        {r ? (
          <>
            <View style={[styles.hero, { borderColor: netColor }]} testID="mr-profit">
              <AppText style={styles.muted}>{t("mr.profit")}</AppText>
              <AppText style={[styles.heroValue, { color: netColor }]}>{formatMoney(r.profit.net)}</AppText>
              <AppText style={styles.muted}>{t("mr.margin")}: {r.profit.margin}%</AppText>
            </View>

            <Card title={t("mr.sales")}>
              <Line label={t("mr.sales")} value={formatMoney(r.sales.total)} strong />
              <AppText style={styles.muted}>{t("mr.bills", { n: r.sales.bills })}</AppText>
              {(["cash", "upi", "card", "credit"] as const).map((m) => <Line key={m} label={modeLabel(m)} value={formatMoney(r.sales.by_mode[m] ?? 0)} />)}
            </Card>

            <Card title={t("mr.expenses")}>
              <Line label={t("mr.expenses")} value={formatMoney(r.expenses.total)} strong />
              {r.expenses.by_category.map((c: any) => <Line key={c.category} label={catLabel(c.category)} value={formatMoney(c.amount)} />)}
            </Card>

            <Card title={t("mr.udhaar")}>
              <Line label={t("mr.given")} value={formatMoney(r.udhaar.credit_given)} />
              <Line label={t("mr.received")} value={formatMoney(r.udhaar.received)} color={colors.success} />
              <Line label={t("mr.pending_end")} value={formatMoney(r.udhaar.pending_at_month_end)} strong color={r.udhaar.pending_at_month_end > 0 ? colors.error : undefined} />
              <AppText style={styles.muted}>{t("mr.owing", { n: r.udhaar.customers_owing })}</AppText>
              {r.udhaar.pending_at_month_end > 0 ? (
                <>
                  <AppText style={styles.sub}>{t("mr.ageing")}</AppText>
                  <Line label={t("mr.d0")} value={formatMoney(r.udhaar.buckets.d0_30)} />
                  <Line label={t("mr.d31")} value={formatMoney(r.udhaar.buckets.d31_60)} />
                  <Line label={t("mr.d61")} value={formatMoney(r.udhaar.buckets.d61_90)} />
                  <Line label={t("mr.d90")} value={formatMoney(r.udhaar.buckets.d90_plus)} color={r.udhaar.buckets.d90_plus > 0 ? colors.error : undefined} />
                  <AppText style={styles.sub}>{t("mr.top_owing")}</AppText>
                  {r.udhaar.top_owing.map((c: any) => <Line key={c.customer_id} label={`${c.name} · ${t("alerts.days", { n: c.oldest_days ?? 0 })}`} value={formatMoney(c.balance)} />)}
                </>
              ) : null}
            </Card>

            <Card title={t("mr.payables")}>
              <Line label={t("mr.purchases")} value={formatMoney(r.payables.purchases_in_month)} />
              <Line label={t("mr.paid")} value={formatMoney(r.payables.paid_in_month)} />
              <Line label={t("mr.payable_end")} value={formatMoney(r.payables.pending_at_month_end)} strong />
            </Card>

            <Card title={t("mr.cash_flow")}>
              <Line label={t("mr.money_in")} value={formatMoney(r.cash_flow.total_in)} color={colors.success} />
              <Line label={t("mr.money_out")} value={formatMoney(r.cash_flow.total_out)} color={colors.error} />
              <Line label={t("mr.net")} value={formatMoney(r.cash_flow.net)} strong />
            </Card>

            <Card title={t("mr.stock")}>
              <Line label={t("mr.stock_cost")} value={formatMoney(r.stock.value_at_cost)} />
              <Line label={t("mr.stock_sell")} value={formatMoney(r.stock.value_at_selling)} />
              <AppText style={styles.muted}>{t("mr.low_n", { n: r.stock.low_stock })} · {t("mr.expired_n", { n: r.stock.expired })}</AppText>
            </Card>

            {r.top_products.length ? (
              <Card title={t("mr.top_products")}>
                {r.top_products.map((p: any) => <Line key={p.name} label={`${p.name} (${p.quantity})`} value={formatMoney(p.amount)} />)}
              </Card>
            ) : null}

            <View style={{ gap: spacing.md }}>
              <View style={{ flexDirection: "row", gap: spacing.md }}>
                <Button label={t("mr.export_pdf")} icon="document-text-outline" onPress={doPdf} loading={busy === "pdf"} style={{ flex: 1 }} testID="mr-pdf" />
                <Button label={t("mr.export_excel")} icon="grid-outline" variant="secondary" onPress={doXlsx} loading={busy === "xlsx"} style={{ flex: 1 }} testID="mr-excel" />
              </View>
              {canEdit ? (
                confirm ? (
                  <View style={styles.card}>
                    <ConfirmBar
                      text={confirm === "close" ? t("mr.close_confirm", { month: monthTitle(month, t) }) : t("mr.reopen_confirm")}
                      confirmLabel={confirm === "close" ? t("mr.close") : t("mr.reopen")}
                      cancelLabel={t("common.cancel")}
                      onCancel={() => setConfirm(null)}
                      onConfirm={() => (confirm === "close" ? close.mutate() : reopen.mutate())}
                      testID="mr-confirm"
                    />
                  </View>
                ) : r.closed ? (
                  <Button label={t("mr.reopen")} variant="ghost" icon="lock-open-outline" onPress={() => setConfirm("reopen")} testID="mr-reopen" />
                ) : (
                  <>
                    <Button label={t("mr.close")} variant="ghost" icon="lock-closed-outline" onPress={() => setConfirm("close")} testID="mr-close" />
                    <AppText style={styles.muted}>{t("mr.close_help")}</AppText>
                  </>
                )
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  arrow: { padding: spacing.md },
  monthText: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  badge: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  scroll: { padding: spacing.lg, gap: spacing.lg },
  muted: { fontSize: 13, color: colors.muted },
  sub: { fontSize: 14, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm },
  hero: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, borderWidth: 2, padding: spacing.xl, alignItems: "center", gap: 2 },
  heroValue: { fontSize: 36, fontWeight: "800" },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: colors.brandPrimary },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md },
  lineLabel: { fontSize: 14, color: colors.onSurface, flexShrink: 1 },
  lineValue: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
}));
