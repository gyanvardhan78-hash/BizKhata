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
import { whatsappLink } from "@/src/utils/whatsapp";
import { useI18n } from "@/src/i18n";
import { formatDate, formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Entry = {
  type: "sale" | "payment";
  id: string;
  date: string;
  amount: number;
  bill_id?: string | null;
  bill_no?: string | null;
  payment_mode?: string | null;
  note?: string | null;
  running_balance: number;
};
type Ledger = {
  customer: { id: string; name: string; phone?: string | null; note?: string | null };
  balance: number;
  oldest_days?: number | null;
  credit_total: number;
  paid_total: number;
  entries: Entry[];
};

export default function CustomerLedger() {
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
  const [pendingId, setPendingId] = useState<string | null>(null);

  const { data, isError } = useQuery({
    queryKey: ["ledger", id],
    queryFn: () => api<Ledger>(`/customers/${id}/ledger`),
    enabled: !!id,
    retry: false,
  });
  // customer was deleted: leave this screen
  useEffect(() => {
    if (isError) router.back();
  }, [isError, router]);

  const delPay = useMutation({
    mutationFn: (pid: string) => api(`/customer-payments/${pid}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger", id] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.show(t("toast.deleted"));
    },
    onError: (e: any) => toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"),
  });

  const bal = data?.balance ?? 0;
  const owes = bal > 0.004;
  const adv = bal < -0.004;
  const color = owes ? colors.error : adv ? colors.brandPrimary : colors.success;

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={data?.customer.name ?? t("udhaar.title")}
        subtitle={data?.customer.phone ?? undefined}
        showBack
        right={
          canEdit && data ? (
            <Pressable onPress={() => router.push(`/customer-form?id=${id}`)} hitSlop={8} testID="ledger-edit">
              <Icon name="create-outline" size={24} color={colors.onSurface} />
            </Pressable>
          ) : null
        }
      />
      <FlatList
        data={data?.entries ?? []}
        keyExtractor={(e) => `${e.type}-${e.id}`}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xl }]}
        ListHeaderComponent={
          <View style={{ gap: spacing.md, marginBottom: spacing.sm }}>
            <View style={styles.balanceCard} testID="ledger-balance-card">
              <AppText style={styles.balLabel}>{owes ? t("udhaar.pending_now") : adv ? t("udhaar.advance") : t("udhaar.settled")}</AppText>
              <AppText style={[styles.balValue, { color }]}>{formatMoney(Math.abs(bal))}</AppText>
              <View style={styles.balRow}>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.balSmallLabel}>{t("udhaar.credit_given")}</AppText>
                  <AppText style={styles.balSmall}>{formatMoney(data?.credit_total ?? 0)}</AppText>
                </View>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.balSmallLabel}>{t("udhaar.received")}</AppText>
                  <AppText style={styles.balSmall}>{formatMoney(data?.paid_total ?? 0)}</AppText>
                </View>
              </View>
            </View>
            <View style={styles.actions}>
              {canEdit && owes ? (
                <Button label={t("udhaar.receive")} icon="cash-outline" onPress={() => router.push(`/payment-form?customer_id=${id}`)} style={{ flex: 1 }} testID="ledger-receive" />
              ) : null}
              {canEdit ? (
                <Button label={t("bill.new")} icon="receipt-outline" variant="secondary" onPress={() => router.push(`/bill-form?customer_id=${id}`)} style={{ flex: 1 }} testID="ledger-new-bill" />
              ) : null}
            </View>
            {owes && data?.oldest_days != null ? <AppText style={{ color: colors.error, fontWeight: "700" }}>{t("alerts.pending_since", { n: data.oldest_days })}</AppText> : null}
            {owes && data?.customer.phone ? (
              <Button
                label={t("alerts.remind_wa")}
                icon="logo-whatsapp"
                variant="secondary"
                small
                onPress={() => Linking.openURL(whatsappLink(data.customer.phone, t("alerts.wa_msg", { name: data.customer.name, shop: profile?.business?.name ?? "", amount: formatMoney(bal) })))}
                testID="ledger-whatsapp"
              />
            ) : null}
            {data?.customer.phone ? (
              <Button label={`${t("udhaar.call")} ${data.customer.phone}`} icon="call-outline" variant="ghost" small onPress={() => Linking.openURL(`tel:${data.customer.phone}`)} testID="ledger-call" />
            ) : null}
            <AppText style={styles.sectionTitle}>{t("udhaar.history")}</AppText>
          </View>
        }
        ListEmptyComponent={data ? <AppText style={styles.empty}>{t("udhaar.no_history")}</AppText> : null}
        renderItem={({ item }) => {
          const isSale = item.type === "sale";
          return (
            <View style={styles.row} testID={`ledger-row-${item.id}`}>
              {item.type === "payment" && pendingId === item.id ? (
                <ConfirmBar
                  text={t("udhaar.delete_payment_confirm")}
                  confirmLabel={t("common.delete")}
                  cancelLabel={t("common.cancel")}
                  onCancel={() => setPendingId(null)}
                  onConfirm={() => {
                    setPendingId(null);
                    delPay.mutate(item.id);
                  }}
                />
              ) : (
                <>
                  <Pressable
                    style={styles.rowMain}
                    onPress={() => (isSale && item.bill_id ? router.push(`/bill-view?id=${item.bill_id}`) : undefined)}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: isSale ? colors.error : colors.success }]}>
                      <Icon name={isSale ? (item.bill_id ? "receipt" : "arrow-up") : "arrow-down"} size={16} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppText style={styles.rowTitle} numberOfLines={1}>
                        {isSale ? (item.bill_no ? t("udhaar.bill_ref", { no: item.bill_no }) : t("udhaar.credit_given")) : t("udhaar.payment_title")}
                      </AppText>
                      <AppText style={styles.rowSub} numberOfLines={1}>
                        {formatDate(item.date)}
                        {item.type === "payment" && item.payment_mode ? ` · ${t(`payment.${item.payment_mode}`)}` : ""}
                        {` · ${t("udhaar.balance")} ${formatMoney(item.running_balance)}`}
                      </AppText>
                    </View>
                    <AppText style={[styles.rowAmount, { color: isSale ? colors.error : colors.success }]}>
                      {isSale ? "+" : "-"}
                      {formatMoney(item.amount)}
                    </AppText>
                  </Pressable>
                  {item.type === "payment" && canEdit ? (
                    <Pressable onPress={() => setPendingId(item.id)} style={styles.delBtn} testID={`payment-delete-${item.id}`}>
                      <Icon name="trash-outline" size={20} color={colors.error} />
                    </Pressable>
                  ) : null}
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
  balRow: { flexDirection: "row", marginTop: spacing.md, gap: spacing.md },
  balSmallLabel: { fontSize: 12, color: colors.muted, fontWeight: "700" },
  balSmall: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  actions: { flexDirection: "row", gap: spacing.md },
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
