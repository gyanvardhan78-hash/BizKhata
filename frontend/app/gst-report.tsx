import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { shareBase64File, XLSX_MIME } from "@/src/utils/fileShare";
import { shareGstPdf } from "@/src/utils/gstPdf";
import { monthTitle } from "@/src/utils/reportPdf";
import { formatDate, formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

const shiftMonth = (m: string, delta: number) => {
  const d = new Date(Date.UTC(parseInt(m.slice(0, 4), 10), parseInt(m.slice(5), 10) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default function GstReport() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const toast = useToast();
  const router = useRouter();
  const { data: profile } = useProfile();
  const thisMonth = todayISO().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);
  const gstin = (profile?.business as any)?.gst?.gstin ?? "";
  const { data: r } = useQuery({ queryKey: ["gst-report", month], queryFn: () => api<any>(`/gst/report?month=${month}`) });

  const doPdf = async () => {
    if (!r) return;
    setBusy("pdf");
    try { await shareGstPdf(r, profile?.business?.name ?? "", gstin, t); } catch { toast.show(t("mr.export_failed"), "error"); } finally { setBusy(null); }
  };
  const doXlsx = async () => {
    setBusy("xlsx");
    try {
      const res = await api<{ filename: string; content_base64: string }>(`/gst/report/export?month=${month}`);
      await shareBase64File(res.filename, res.content_base64, XLSX_MIME);
    } catch { toast.show(t("mr.export_failed"), "error"); } finally { setBusy(null); }
  };

  const Line = ({ a, b, strong }: { a: string; b: string; strong?: boolean }) => (
    <View style={styles.line}><AppText style={[styles.lineA, strong && { fontWeight: "800" }]}>{a}</AppText><AppText style={[styles.lineB, strong && { fontSize: 16 }]}>{b}</AppText></View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("gst.report_title")} showBack />
      <View style={styles.monthBar}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} style={styles.arrow} testID="gst-prev"><Icon name="chevron-back" size={24} color={colors.onSurface} /></Pressable>
        <AppText style={styles.monthText}>{monthTitle(month, t)}</AppText>
        <Pressable onPress={() => month < thisMonth && setMonth(shiftMonth(month, 1))} style={[styles.arrow, month >= thisMonth && { opacity: 0.3 }]} testID="gst-next"><Icon name="chevron-forward" size={24} color={colors.onSurface} /></Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {r ? (
          <>
            <View style={styles.hero} testID="gst-total-card">
              <AppText style={styles.muted}>{t("gst.total_tax")}</AppText>
              <AppText style={styles.heroValue}>{formatMoney(r.total_tax)}</AppText>
              <AppText style={styles.muted}>{t("gst.invoices_n", { n: r.invoices })} · {t("gst.total_invoice")} {formatMoney(r.totals.total)}</AppText>
            </View>
            {r.invoices === 0 ? <AppText style={styles.muted}>{t("gst.none")}</AppText> : null}

            {r.by_rate.length ? (
              <View style={styles.card}>
                <AppText style={styles.cardTitle}>{t("gst.by_rate")}</AppText>
                {r.by_rate.map((x: any) => (
                  <View key={x.rate} style={{ gap: 2 }}>
                    <Line a={`${x.rate}%`} b={`${t("gst.taxable")} ${formatMoney(x.taxable)}`} strong />
                    <AppText style={styles.muted}>{t("gst.cgst")} {formatMoney(x.cgst)} · {t("gst.sgst")} {formatMoney(x.sgst)} · {t("gst.igst")} {formatMoney(x.igst)}</AppText>
                  </View>
                ))}
                <Line a={t("gst.taxable")} b={formatMoney(r.totals.taxable)} strong />
              </View>
            ) : null}

            {r.b2b.length ? (
              <View style={styles.card}>
                <AppText style={styles.cardTitle}>{t("gst.b2b")}</AppText>
                {r.b2b.map((x: any) => (
                  <View key={x.bill_no} style={{ gap: 2 }}>
                    <Line a={`${x.bill_no} · ${x.customer ?? ""}`} b={formatMoney(x.total)} />
                    <AppText style={styles.muted}>{x.gstin} · {formatDate(x.date)} · {t("gst.total_tax")} {formatMoney(x.tax)}</AppText>
                  </View>
                ))}
              </View>
            ) : null}

            <View style={styles.card}>
              <AppText style={styles.cardTitle}>{t("gst.b2c")}</AppText>
              <Line a={t("gst.invoices_n", { n: r.b2c.count })} b={formatMoney(r.b2c.total)} />
              <AppText style={styles.muted}>{t("gst.taxable")} {formatMoney(r.b2c.taxable)} · {t("gst.total_tax")} {formatMoney(r.b2c.tax)}</AppText>
            </View>

            {r.hsn.length ? (
              <View style={styles.card}>
                <AppText style={styles.cardTitle}>{t("gst.hsn_summary")}</AppText>
                {r.hsn.map((x: any) => (
                  <Line key={`${x.hsn}-${x.rate}`} a={`${x.hsn} · ${x.name} · ${x.rate}%`} b={formatMoney(x.taxable)} />
                ))}
              </View>
            ) : null}

            {r.cancelled?.length ? (
              <View style={styles.card} testID="gst-cancelled">
                <AppText style={styles.cardTitle}>{t("cancel.report_cancelled")}</AppText>
                {r.cancelled.map((x: any) => (
                  <Pressable key={x.id} onPress={() => router.push(`/bill-view?id=${x.id}`)}>
                    <Line a={`${x.bill_no} · ${formatDate(x.date)}`} b={formatMoney(x.total)} />
                    {x.reason ? <AppText style={styles.muted}>{x.reason}</AppText> : null}
                  </Pressable>
                ))}
              </View>
            ) : null}

            {r.quick_sales_excluded.count > 0 ? (
              <AppText style={styles.warn} testID="gst-excluded">{t("gst.excluded", { n: r.quick_sales_excluded.count, amount: formatMoney(r.quick_sales_excluded.amount) })}</AppText>
            ) : null}

            <View style={{ flexDirection: "row", gap: spacing.md }}>
              <Button label={t("mr.export_pdf")} icon="document-text-outline" onPress={doPdf} loading={busy === "pdf"} style={{ flex: 1 }} testID="gst-pdf" />
              <Button label={t("mr.export_excel")} icon="grid-outline" variant="secondary" onPress={doXlsx} loading={busy === "xlsx"} style={{ flex: 1 }} testID="gst-excel" />
            </View>
            <AppText style={styles.muted}>{t("gst.disclaimer")}</AppText>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg },
  arrow: { padding: spacing.md },
  monthText: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  scroll: { padding: spacing.lg, gap: spacing.md },
  muted: { fontSize: 12, color: colors.muted },
  warn: { fontSize: 13, color: colors.warning, fontWeight: "700" },
  hero: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: 2, ...shadow1 },
  heroValue: { fontSize: 34, fontWeight: "800", color: colors.brandPrimary },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  cardTitle: { fontSize: 16, fontWeight: "800", color: colors.brandPrimary },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  lineA: { fontSize: 14, color: colors.onSurface, flexShrink: 1 },
  lineB: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
}));
