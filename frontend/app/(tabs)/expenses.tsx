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
import { useConfirm } from "@/src/components/ui/confirm";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { usePerm } from "@/src/hooks/usePerm";
import { DateFilter } from "@/src/constants";
import { formatDate, formatMoney, todayISO } from "@/src/utils/format";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function Expenses() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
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
    queryKey: ["expenses", filter, from, to],
    queryFn: () => api<{ items: any[]; total: number }>(`/expenses${qs}`),
  });

  const del = useMutation({
    mutationFn: (id: string) => api(`/expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.show(t("toast.deleted"));
    },
    onError: (e: any) => toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"),
  });

  const catLabel = (c: string) => {
    const key = `categories.${c}`;
    const label = t(key);
    return label === key ? c : label;
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("expenses.title")} showLang />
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
              icon="wallet-outline"
              title={t("expenses.empty")}
              subtitle={t("expenses.empty_sub")}
              actionLabel={canEdit ? t("expenses.add") : undefined}
              actionIcon="add"
              onAction={canEdit ? () => router.push("/expense-form") : undefined}
              testID="expenses-empty"
            />
          )
        }
        renderItem={({ item }) => (
          <View style={styles.row} testID={`expense-row-${item.id}`}>
            {pendingId === item.id ? (
              <View style={styles.confirmBar}>
                <AppText style={styles.confirmText}>{t("expenses.delete_confirm")}</AppText>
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
            <Pressable style={styles.rowMain} onPress={() => canEdit && router.push(`/expense-form?id=${item.id}`)}>
            <View style={[styles.rowIcon, { backgroundColor: colors.warning }]}>
              <Icon name="arrow-up" size={16} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <AppText style={styles.rowTitle} numberOfLines={1}>
                {catLabel(item.category)}
              </AppText>
              <AppText style={styles.rowSub}>
                {formatDate(item.date)} · {t(`payment.${item.payment_mode}`)}
              </AppText>
            </View>
            <AppText style={[styles.rowAmount, { color: colors.error }]}>{formatMoney(item.amount)}</AppText>
            </Pressable>
            {canEdit && canDelete ? (
              <Pressable onPress={() => setPendingId(item.id)} testID={`expense-delete-${item.id}`} style={styles.delBtn}>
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
          style={[styles.fab, { bottom: bottomChrome + spacing.lg }]}
          onPress={() => router.push("/expense-form")}
          testID="expenses-fab"
        >
          <Icon name="add" size={28} color={colors.onBrandPrimary} />
          <AppText style={styles.fabText}>{t("expenses.add")}</AppText>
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
  fabText: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 16 },
}));
