import { useState } from "react";
import { FlatList, Pressable, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { EmptyState } from "@/src/components/ui/empty";
import { useConfirm } from "@/src/components/ui/confirm";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { usePerm } from "@/src/hooks/usePerm";
import { formatDate, formatMoney } from "@/src/utils/format";
import { usesNativeTabs } from "@/src/navigation";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

function stockState(p: any): "in" | "low" | "out" {
  if (p.quantity <= 0) return "out";
  if (p.quantity <= p.low_stock_level) return "low";
  return "in";
}

export default function Stock() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, lang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const toast = useToast();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const { canDelete } = usePerm();
  const bottomChrome = usesNativeTabs ? insets.bottom : 0;

  const [search, setSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["products", search],
    queryFn: () => api<{ items: any[]; count: number; limit: number }>(`/products${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  });

  const atLimit = data ? data.count >= data.limit : false;

  const del = useMutation({
    mutationFn: (id: string) => api(`/products/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.show(t("toast.deleted"));
    },
    onError: (e: any) => toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"),
  });

  const onAdd = () => {
    if (atLimit) {
      toast.show(t("stock.limit_reached", { limit: data!.limit }), "error");
      return;
    }
    router.push("/product-form");
  };

  const badge = { in: colors.success, low: colors.warning, out: colors.error };
  const badgeLabel = { in: t("stock.in_stock"), low: t("stock.low"), out: t("stock.out") };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("stock.title")} showLang />
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Icon name="search" size={18} color={colors.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t("stock.search_ph")}
            placeholderTextColor={colors.muted}
            style={[styles.searchInput, { fontFamily: lang === "hi" ? "NotoSansDevanagari" : "NotoSans" }]}
            testID="stock-search"
          />
        </View>
        {data ? (
          <AppText style={styles.count}>
            {data.count}/{data.limit}
          </AppText>
        ) : null}
      </View>

      <FlatList
        data={data?.items ?? []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={[styles.list, { paddingBottom: bottomChrome + 96 }]}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon="cube-outline"
              title={t("stock.empty")}
              subtitle={t("stock.empty_sub")}
              actionLabel={canEdit ? t("stock.add_product") : undefined}
              actionIcon="add"
              onAction={canEdit ? onAdd : undefined}
              testID="stock-empty"
            />
          )
        }
        renderItem={({ item }) => {
          const st = stockState(item);
          return (
            <View style={styles.row} testID={`product-row-${item.id}`}>
              {pendingId === item.id ? (
                <View style={styles.confirmBar}>
                  <AppText style={styles.confirmText}>{t("stock.delete_confirm")}</AppText>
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
              <Pressable style={styles.rowMain} onPress={() => canEdit && router.push(`/product-form?id=${item.id}`)}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText style={styles.rowTitle} numberOfLines={1}>
                  {item.name}
                </AppText>
                <AppText style={styles.rowSub}>
                  {formatMoney(item.selling_price)} · {item.quantity} {t(`units.${item.unit}`) === `units.${item.unit}` ? item.unit : t(`units.${item.unit}`)}
                </AppText>
                {item.expiry_date ? (
                  <AppText style={[styles.expiry, { color: new Date(item.expiry_date) < new Date() ? colors.error : colors.warning }]}>
                    {new Date(item.expiry_date) < new Date()
                      ? t("stock.expired_on", { date: formatDate(item.expiry_date) })
                      : t("stock.expires_on", { date: formatDate(item.expiry_date) })}
                  </AppText>
                ) : null}
              </View>
              <View style={[styles.badge, { backgroundColor: badge[st] }]}>
                <AppText style={styles.badgeText}>{badgeLabel[st]}</AppText>
              </View>
              </Pressable>
              {canEdit && canDelete ? (
                <Pressable onPress={() => setPendingId(item.id)} testID={`product-delete-${item.id}`} style={styles.delBtn}>
                  <Icon name="trash-outline" size={20} color={colors.error} />
                </Pressable>
              ) : null}
              </>
              )}
            </View>
          );
        }}
      />

      {canEdit ? (
        <Pressable style={[styles.fab, { bottom: bottomChrome + spacing.lg }]} onPress={onAdd} testID="stock-fab">
          <Icon name="add" size={28} color={colors.onBrandPrimary} />
          <AppText style={styles.fabText}>{t("stock.add_product")}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  searchWrap: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    height: 52,
  },
  searchInput: { flex: 1, fontSize: 16, color: colors.onSurface },
  count: { fontSize: 14, fontWeight: "700", color: colors.muted },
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
  rowTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 14, color: colors.muted },
  expiry: { fontSize: 13, fontWeight: "600" },
  badge: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.pill },
  badgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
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
