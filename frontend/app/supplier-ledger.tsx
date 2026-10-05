import { useEffect, useState } from "react";
import { FlatList, Linking, Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Entry = { id: string; type: "purchase" | "payment"; date: string; amount: number; payment_mode?: string | null; note?: string | null; running_balance: number };

export default function SupplierLedger() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const [pending, setPending] = useState<string | null>(null);
  const [confirmSupplier, setConfirmSupplier] = useState(false);

  const { data } = useQuery({
    queryKey: ["supplier-ledger", id],
    queryFn: () => api<{ supplier: { name: string; phone?: string | null }; balance: number; purchases_total: number; paid_total: number; entries: Entry[] }>(`/suppliers/${id}/ledger`),
    enabled: !!id,
    retry: false,
  });
  const refresh = () => {
    ["supplier-ledger", "suppliers", "expenses", "dashboard", "monthly", "cashflow", "alerts", "reports"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };
  const delEntry = useMutation({
    mutationFn: (eid: string) => api(`/supplier-entries/${eid}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast.show(t("toast.deleted")); },
    onError: (e: any) => toast.show(String(e?.detail).includes("payments_exceed") ? t("sup.payments_exceed") : t("toast.error"), "error"),
  });
  const delSupplier = useMutation({
    mutationFn: () => api(`/suppliers/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppliers"] }); router.back(); },
    onError: (e: any) => { setConfirmSupplier(false); toast.show(String(e?.detail).includes("supplier_has_balance") ? t("sup.has_balance") : t("toast.error"), "error"); },
  });

  const bal = data?.balance ?? 0;
  const owes = bal > 0.004;

  return (
    <View style={styles.root}>
      <ScreenHeader title={data?.supplier.name ?? t("sup.title")} subtitle={data?.supplier.phone ?? undefined} showBack />
      <FlatList
        data={data?.entries ?? []}
        keyExtractor={(e) => e.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xl }]}
        ListHeaderComponent={
          <View style={{ gap: spacing.md, marginBottom: spacing.sm }}>
            <View style={styles.balanceCard} testID="supplier-balance">
              <AppText style={styles.balLabel}>{owes ? t("sup.balance") : t("sup.settled")}</AppText>
              <AppText style={[styles.balValue, { color: owes ? colors.error : colors.success }]}>{formatMoney(Math.max(bal, 0))}</AppText>
              <View style={{ flexDirection: "row", gap: spacing.md, marginTop: spacing.sm }}>
                <View style={{ flex: 1 }}><AppText style={styles.smallLabel}>{t("sup.purchases")}</AppText><AppText style={styles.small}>{formatMoney(data?.purchases_total ?? 0)}</AppText></View>
                <View style={{ flex: 1 }}><AppText style={styles.smallLabel}>{t("sup.paid")}</AppText><AppText style={styles.small}>{formatMoney(data?.paid_total ?? 0)}</AppText></View>
              </View>
            </View>
            {canEdit ? (
              <View style={{ flexDirection: "row", gap: spacing.md }}>
                {owes ? <Button label={t("sup.pay")} icon="cash-outline" onPress={() => router.push(`/supplier-entry?supplier_id=${id}&type=payment`)} style={{ flex: 1 }} testID="supplier-pay" /> : null}
                <Button label={t("sup.purchase")} icon="cart-outline" variant="secondary" onPress={() => router.push(`/supplier-entry?supplier_id=${id}&type=purchase`)} style={{ flex: 1 }} testID="supplier-purchase" />
              </View>
            ) : null}
            {data?.supplier.phone ? <Button label={`${t("udhaar.call")} ${data.supplier.phone}`} icon="call-outline" variant="ghost" small onPress={() => Linking.openURL(`tel:${data.supplier.phone}`)} /> : null}
            <AppText style={styles.sectionTitle}>{t("sup.history")}</AppText>
          </View>
        }
        ListEmptyComponent={data ? <AppText style={styles.empty}>{t("sup.none")}</AppText> : null}
        ListFooterComponent={
          canEdit && data ? (
            confirmSupplier ? (
              <View style={styles.row}><ConfirmBar text={t("sup.delete_confirm")} confirmLabel={t("common.delete")} cancelLabel={t("common.cancel")} onCancel={() => setConfirmSupplier(false)} onConfirm={() => delSupplier.mutate()} testID="supplier-delete-confirm" /></View>
            ) : (
              <Button label={t("common.delete")} variant="ghost" small icon="trash-outline" onPress={() => setConfirmSupplier(true)} style={{ marginTop: spacing.lg }} testID="supplier-delete" />
            )
          ) : null
        }
        renderItem={({ item }) => {
          const isPur = item.type === "purchase";
          return (
            <View style={styles.row} testID={`supplier-entry-${item.id}`}>
              {pending === item.id ? (
                <ConfirmBar text={t("sup.delete_entry")} confirmLabel={t("common.delete")} cancelLabel={t("common.cancel")} onCancel={() => setPending(null)} onConfirm={() => { setPending(null); delEntry.mutate(item.id); }} />
              ) : (
                <>
                  <View style={styles.rowMain}>
                    <View style={[styles.rowIcon, { backgroundColor: isPur ? colors.error : colors.success }]}><Icon name={isPur ? "cart" : "cash"} size={16} color="#FFFFFF" /></View>
                    <View style={{ flex: 1 }}>
                      <AppText style={styles.rowTitle}>{isPur ? t("sup.purchase_title") : t("sup.pay_title")}</AppText>
                      <AppText style={styles.rowSub} numberOfLines={1}>{formatDate(item.date)}{!isPur && item.payment_mode ? ` · ${t(`payment.${item.payment_mode}`)}` : ""} · {t("udhaar.balance")} {formatMoney(item.running_balance)}</AppText>
                    </View>
                    <AppText style={[styles.rowAmount, { color: isPur ? colors.error : colors.success }]}>{isPur ? "+" : "-"}{formatMoney(item.amount)}</AppText>
                  </View>
                  {canEdit ? <Pressable onPress={() => setPending(item.id)} style={styles.delBtn} testID={`supplier-entry-delete-${item.id}`}><Icon name="trash-outline" size={20} color={colors.error} /></Pressable> : null}
                </>
              )}
            </View>
          );
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  list: { padding: spacing.lg, gap: spacing.sm },
  balanceCard: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.xs, ...shadow1 },
  balLabel: { fontSize: 14, fontWeight: "700", color: colors.muted },
  balValue: { fontSize: 36, fontWeight: "800" },
  smallLabel: { fontSize: 12, color: colors.muted, fontWeight: "700" },
  small: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  sectionTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm },
  empty: { color: colors.muted, textAlign: "center", marginTop: spacing.xl },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, ...shadow1 },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowIcon: { width: 32, height: 32, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  rowAmount: { fontSize: 16, fontWeight: "800" },
  delBtn: { padding: spacing.md },
}));
