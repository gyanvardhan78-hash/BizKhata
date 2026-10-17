import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { DateFilterBar } from "@/src/components/date-filter";
import { EmptyState } from "@/src/components/ui/empty";
import { useGate } from "@/src/hooks/useGate";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { usePerm } from "@/src/hooks/usePerm";
import { DateFilter } from "@/src/constants";
import { formatDate, formatMoney, todayISO } from "@/src/utils/format";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function Sales() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { gate } = useGate();
  const qc = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const toast = useToast();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const { canDelete } = usePerm();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const [filter, setFilter] = useState<DateFilter>("today");
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());

  const qs = `?filter=${filter}` + (filter === "custom" ? `&from=${from}&to=${to}` : "");
  const { data, isLoading } = useQuery({
    queryKey: ["sales", filter, from, to],
    queryFn: () => api<{ items: any[]; total: number }>(`/sales${qs}`),
  });

  const del = useMutation({
    mutationFn: (id: string) => api(`/sales/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      toast.show(t("toast.deleted"));
    },
    onError: (e: any) => toast.show(String(e?.detail).includes("gst_bill_use_cancel") ? t("cancel.gst_use_cancel") : `${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"),
  });

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("sales.title")} showLang />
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
      <View style={styles.totalBar}>
        <AppText style={styles.totalLabel}>{t("common.total")}</AppText>
        <AppText style={styles.totalValue}>{formatMoney(data?.total ?? 0)}</AppText>
      </View>

      <FlatList
        data={data?.items ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={[styles.list, { paddingBottom: bottomChrome + 96 }]}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon="cart-outline"
              title={t("sales.empty")}
              subtitle={t("sales.empty_sub")}
              actionLabel={canEdit ? t("sales.add") : undefined}
              actionIcon="add"
              onAction={canEdit ? () => router.push("/sale-form") : undefined}
              testID="sales-empty"
            />
          )
        }
        renderItem={({ item }) => (
          <View style={styles.row} testID={`sale-row-${item.id}`}>
            {pendingId === item.id ? (
              <View style={styles.confirmBar}>
                <AppText style={styles.confirmText}>{t("sales.delete_confirm")}</AppText>
                <View style={styles.confirmActions}>
                  <Pressable style={styles.confirmCancel} onPress={() => setPendingId(null)} testID="confirm-cancel">
                    <AppText style={styles.confirmCancelText}>{t("common.cancel")}</AppText>
                  </Pressable>
                  <Pressable style={styles.confirmDelete} onPress={() => { setPendingId(null); del.mutate(item.id); }} testID="confirm-ok">
                    <AppText style={styles.confirmDeleteText}>{t("common.delete")}</AppText>
                  </Pressable>
                </View>
              </View>
            ) : (
            <>
            <Pressable style={styles.rowMain} onPress={() => (item.bill_id ? router.push(`/bill-view?id=${item.bill_id}`) : canEdit && router.push(`/sale-form?id=${item.id}`))}>
            <View style={[styles.rowIcon, { backgroundColor: colors.success }]}>
              <Icon name={item.bill_id ? "receipt" : "arrow-down"} size={16} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <AppText style={styles.rowTitle} numberOfLines={1}>
                {item.bill_no ? t("udhaar.bill_ref", { no: item.bill_no }) : item.product_name || item.customer_name || t("nav.sales")}
              </AppText>
              <AppText style={styles.rowSub}>
                {formatDate(item.date)} · {t(`payment.${item.payment_mode}`)}{item.bill_no && item.customer_name ? ` · ${item.customer_name}` : ""}
              </AppText>
            </View>
            <AppText style={[styles.rowAmount, { color: colors.success }]}>{formatMoney(item.amount)}</AppText>
            </Pressable>
            {canEdit && canDelete ? (
              <Pressable onPress={() => setPendingId(item.id)} testID={`sale-delete-${item.id}`} style={styles.delBtn}>
                <Icon name="trash-outline" size={20} color={colors.error} />
              </Pressable>
            ) : null}
            </>
            )}
          </View>
        )}
      />

      {canEdit ? (
        <Pressable
          style={[styles.fabBill, { bottom: bottomChrome + spacing.lg }]}
          onPress={() => gate("bills", () => router.push("/bill-form"))}
          testID="sales-fab-bill"
        >
          <Icon name="receipt-outline" size={22} color={colors.brandPrimary} />
          <AppText style={styles.fabBillText}>{t("bill.new")}</AppText>
        </Pressable>
      ) : null}
      {canEdit ? (
        <Pressable
          style={[styles.fab, { bottom: bottomChrome + spacing.lg }]}
          onPress={() => router.push("/sale-form")}
          testID="sales-fab"
        >
          <Icon name="add" size={28} color={colors.onBrandPrimary} />
          <AppText style={styles.fabText}>{t("sales.add")}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  totalBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  totalLabel: { fontSize: 14, color: colors.muted, fontWeight: "700" },
  totalValue: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  list: { paddingHorizontal: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.lg,
    ...shadow1,
  },
  rowIcon: { width: 32, height: 32, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  rowAmount: { fontSize: 16, fontWeight: "800" },
  confirmBar: { flex: 1, gap: spacing.md },
  confirmText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  confirmActions: { flexDirection: "row", gap: spacing.md },
  confirmCancel: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: "center", borderWidth: 1, borderColor: colors.divider },
  confirmCancelText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  confirmDelete: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: "center", backgroundColor: colors.error },
  confirmDeleteText: { fontSize: 15, fontWeight: "800", color: colors.onError },
  delBtn: { padding: spacing.md },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  fab: {
    position: "absolute",
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.xl,
    height: 56,
    borderRadius: radius.pill,
    ...shadow1,
  },
  fabBill: {
    position: "absolute",
    left: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.lg,
    height: 56,
    borderRadius: radius.pill,
    ...shadow1,
  },
  fabBillText: { color: colors.onBrandSecondary, fontWeight: "800", fontSize: 15 },
  fabText: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 16 },
}));
