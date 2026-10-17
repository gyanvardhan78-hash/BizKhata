import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { ConfirmBar } from "@/src/components/ui/confirm-bar";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { usePerm } from "@/src/hooks/usePerm";
import { Input } from "@/src/components/ui/input";
import { Bill, BillBusiness, shareBillPdf } from "@/src/utils/billPdf";
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing } from "@/src/theme";

type Resp = { bill: Bill; business: BillBusiness };

export default function BillView() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const [confirmDel, setConfirmDel] = useState(false);
  const [reason, setReason] = useState("");
  const { canDelete } = usePerm();
  const [sharing, setSharing] = useState(false);

  const { data, isLoading } = useQuery({ queryKey: ["bill", id], queryFn: () => api<Resp>(`/bills/${id}`), enabled: !!id, retry: false });

  const del = useMutation({
    mutationFn: () => api(`/bills/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      ["sales", "dashboard", "products", "reports", "customers", "ledger"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.show(t("bill.deleted"));
      router.back();
    },
    onError: (e: any) => {
      setConfirmDel(false);
      toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error");
    },
  });

  const cancel = useMutation({
    mutationFn: () => api(`/bills/${id}/cancel`, { method: "POST", body: { reason: reason.trim() || null } }),
    onSuccess: () => {
      ["bill", "sales", "dashboard", "products", "reports", "customers", "ledger", "gst-report", "alerts"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setConfirmDel(false);
      toast.show(t("cancel.done"));
    },
    onError: (e: any) => {
      setConfirmDel(false);
      toast.show(String(e?.detail).includes("already_cancelled") ? t("cancel.already") : `${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error");
    },
  });

  const share = async () => {
    if (!data) return;
    setSharing(true);
    try {
      await shareBillPdf({ ...data.bill, place_of_supply_name: (data as any).place_of_supply_name }, data.business, t);
    } catch {
      toast.show(t("bill.pdf_failed"), "error");
    } finally {
      setSharing(false);
    }
  };

  const bill = data?.bill;
  const biz = data?.business;

  return (
    <View style={styles.root}>
      <ScreenHeader title={bill ? t("bill.bill_ref", { no: bill.bill_no }) : t("bill.title")} showBack />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]} showsVerticalScrollIndicator={false}>
        {isLoading ? <AppText style={styles.muted}>{t("common.loading")}</AppText> : null}
        {bill ? (
          <View style={styles.paper} testID="bill-paper">
            {bill.cancelled ? (
              <View style={styles.cancelBanner} testID="bill-cancelled"><AppText style={styles.cancelText}>{t("cancel.banner")}{bill.cancel_reason ? ` · ${bill.cancel_reason}` : ""}</AppText></View>
            ) : null}
            <AppText style={styles.biz}>{biz?.name}</AppText>
            {biz?.address ? <AppText style={styles.muted}>{biz.address}</AppText> : null}
            {biz?.phone ? <AppText style={styles.muted}>{biz.phone}</AppText> : null}
            {bill.gst && biz?.gstin ? <AppText style={styles.metaStrong}>{t("gst.gstin_label")}: {biz.gstin}</AppText> : null}
            {bill.invoice_type === "tax_invoice" || bill.invoice_type === "bill_of_supply" ? (
              <AppText style={styles.invType} testID="bill-invoice-type">{bill.invoice_type === "tax_invoice" ? t("gst.tax_invoice") : t("gst.bill_of_supply")}</AppText>
            ) : null}
            <View style={styles.metaRow}>
              <View>
                <AppText style={styles.metaStrong}>{t("bill.bill_no")} {bill.bill_no}</AppText>
                <AppText style={styles.muted}>{formatDate(bill.date)}</AppText>
              </View>
              {bill.customer_name ? (
                <View style={{ alignItems: "flex-end" }}>
                  <AppText style={styles.muted}>{t("bill.sold_to")}</AppText>
                  <AppText style={styles.metaStrong}>{bill.customer_name}</AppText>
                  {bill.gst && bill.customer_gstin ? <AppText style={styles.muted}>{t("gst.gstin_label")}: {bill.customer_gstin}</AppText> : null}
                </View>
              ) : null}
            </View>
            <View style={styles.tableHead}>
              <AppText style={[styles.th, { flex: 1 }]}>{t("bill.items")}</AppText>
              <AppText style={[styles.th, styles.right, { width: 64 }]}>{t("bill.qty")}</AppText>
              <AppText style={[styles.th, styles.right, { width: 84 }]}>{t("bill.amount")}</AppText>
            </View>
            {bill.items.map((i, idx) => (
              <View key={idx} style={styles.tr}>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.td}>{i.name}</AppText>
                  <AppText style={styles.muted}>{formatMoney(i.price)}{bill.gst && bill.gst.scheme === "regular" ? `  ·  ${t("gst.item_rate")} ${i.gst_rate ?? 0}%${i.hsn ? `  ·  ${t("gst.hsn_label")} ${i.hsn}` : ""}` : ""}</AppText>
                </View>
                <AppText style={[styles.td, styles.right, { width: 64 }]}>{Math.round(i.quantity * 1000) / 1000}{i.unit ? ` ${i.unit}` : ""}</AppText>
                <AppText style={[styles.td, styles.right, { width: 84 }]}>{formatMoney(i.amount)}</AppText>
              </View>
            ))}
            <View style={styles.totals}>
              <View style={styles.totalLine}>
                <AppText style={styles.muted}>{t("bill.subtotal")}</AppText>
                <AppText style={styles.td}>{formatMoney(bill.subtotal)}</AppText>
              </View>
              {bill.gst && bill.gst.scheme === "regular" ? (
                <>
                  <View style={styles.totalLine}><AppText style={styles.muted}>{t("gst.taxable")}</AppText><AppText style={styles.td}>{formatMoney(bill.gst.taxable)}</AppText></View>
                  {bill.gst.inter_state ? (
                    <View style={styles.totalLine}><AppText style={styles.muted}>{t("gst.igst")}</AppText><AppText style={styles.td}>{formatMoney(bill.gst.igst)}</AppText></View>
                  ) : (
                    <>
                      <View style={styles.totalLine}><AppText style={styles.muted}>{t("gst.cgst")}</AppText><AppText style={styles.td}>{formatMoney(bill.gst.cgst)}</AppText></View>
                      <View style={styles.totalLine}><AppText style={styles.muted}>{t("gst.sgst")}</AppText><AppText style={styles.td}>{formatMoney(bill.gst.sgst)}</AppText></View>
                    </>
                  )}
                </>
              ) : null}
              {bill.discount > 0 ? (
                <View style={styles.totalLine}>
                  <AppText style={styles.muted}>{t("bill.discount")}</AppText>
                  <AppText style={styles.td}>- {formatMoney(bill.discount)}</AppText>
                </View>
              ) : null}
              <View style={[styles.totalLine, styles.grand]}>
                <AppText style={styles.grandText}>{t("bill.total")}</AppText>
                <AppText style={styles.grandText} testID="bill-view-total">{formatMoney(bill.total)}</AppText>
              </View>
            </View>
            {bill.gst && bill.total_words ? <AppText style={styles.words}>{t("gst.words")}: {bill.total_words}</AppText> : null}
            {bill.payment_mode === "credit" ? (
              <AppText style={styles.unpaid}>{t("bill.unpaid", { amount: formatMoney(bill.total) })}</AppText>
            ) : (
              <AppText style={styles.muted}>{t("bill.paid_by")}: {t(`payment.${bill.payment_mode}`)}</AppText>
            )}
            {bill.note ? <AppText style={styles.muted}>{bill.note}</AppText> : null}
          </View>
        ) : null}

        {bill && canEdit && canDelete && !bill.cancelled ? (
          confirmDel ? (
            <View style={styles.confirmBox}>
              {bill.gst ? <Input label={t("cancel.reason")} value={reason} onChangeText={setReason} testID="cancel-reason" /> : null}
              <ConfirmBar
                text={bill.gst ? t("cancel.confirm") : t("bill.delete_confirm")}
                confirmLabel={bill.gst ? t("cancel.cancel") : t("common.delete")}
                cancelLabel={t("common.back") === "common.back" ? t("common.cancel") : t("common.back")}
                onCancel={() => setConfirmDel(false)}
                onConfirm={() => (bill.gst ? cancel.mutate() : del.mutate())}
                testID="bill-delete-confirm"
              />
            </View>
          ) : (
            <Button label={bill.gst ? t("cancel.cancel") : t("common.delete")} variant="danger" icon={bill.gst ? "close-circle-outline" : "trash-outline"} onPress={() => setConfirmDel(true)} testID={bill.gst ? "bill-cancel" : "bill-delete"} />
          )
        ) : null}
      </ScrollView>
      {bill ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button label={t("bill.share_pdf")} icon="share-outline" onPress={share} loading={sharing} testID="bill-share" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  muted: { fontSize: 13, color: colors.muted },
  paper: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.xs, ...shadow1 },
  biz: { fontSize: 22, fontWeight: "800", color: colors.brandPrimary },
  metaRow: { flexDirection: "row", justifyContent: "space-between", marginVertical: spacing.md },
  metaStrong: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  tableHead: { flexDirection: "row", backgroundColor: colors.brandSecondary, padding: spacing.sm, borderRadius: radius.sm, gap: spacing.sm },
  th: { fontSize: 12, fontWeight: "800", color: colors.onBrandSecondary },
  right: { textAlign: "right" },
  tr: { flexDirection: "row", paddingVertical: spacing.sm, gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  td: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  totals: { marginTop: spacing.md, gap: spacing.xs },
  totalLine: { flexDirection: "row", justifyContent: "space-between" },
  grand: { borderTopWidth: 2, borderTopColor: colors.onSurface, paddingTop: spacing.sm, marginTop: spacing.xs },
  grandText: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  cancelBanner: { borderWidth: 2, borderColor: "#DC2626", borderRadius: radius.sm, paddingVertical: spacing.xs, paddingHorizontal: spacing.md, alignSelf: "flex-start", marginBottom: spacing.sm },
  cancelText: { color: "#DC2626", fontWeight: "800", fontSize: 14 },
  invType: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary, marginTop: spacing.xs },
  words: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  unpaid: { color: colors.error, fontWeight: "800", marginTop: spacing.md },
  confirmBox: { backgroundColor: colors.surfaceSecondary, padding: spacing.lg, borderRadius: radius.md },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
