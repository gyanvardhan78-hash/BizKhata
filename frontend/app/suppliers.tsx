import { useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { ScreenHeader } from "@/src/components/ui/header";
import { EmptyState } from "@/src/components/ui/empty";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Supplier = { id: string; name: string; phone?: string | null; balance: number };

export default function Suppliers() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => api<{ items: Supplier[]; total_payable: number }>("/suppliers"),
  });
  const create = useMutation({
    mutationFn: () => api("/suppliers", { method: "POST", body: { name: name.trim(), phone: phone.trim() || null } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppliers"] }); setAdding(false); setName(""); setPhone(""); },
    onError: (e: any) => toast.show(String(e?.detail).includes("supplier_exists") ? t("sup.exists") : t("toast.error"), "error"),
  });

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("sup.title")} showBack />
      <View style={styles.totalCard} testID="suppliers-total">
        <AppText style={styles.totalLabel}>{t("sup.total")}</AppText>
        <AppText style={styles.totalValue}>{formatMoney(data?.total_payable ?? 0)}</AppText>
      </View>
      {adding ? (
        <View style={styles.addBox}>
          <Input label={t("sup.name")} value={name} onChangeText={setName} testID="supplier-name" />
          <Input label={`${t("sup.phone")} (${t("common.optional")})`} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="supplier-phone" />
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <Button label={t("common.cancel")} variant="secondary" small onPress={() => setAdding(false)} style={{ flex: 1 }} />
            <Button label={t("common.save")} small loading={create.isPending} disabled={!name.trim()} onPress={() => create.mutate()} style={{ flex: 1 }} testID="supplier-save" />
          </View>
        </View>
      ) : null}
      <FlatList
        data={data?.items ?? []}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }]}
        ListEmptyComponent={isLoading || adding ? null : (
          <EmptyState icon="storefront-outline" title={t("sup.empty")} subtitle={t("sup.empty_sub")}
            actionLabel={canEdit ? t("sup.add") : undefined} actionIcon="add" onAction={canEdit ? () => setAdding(true) : undefined} testID="suppliers-empty" />
        )}
        renderItem={({ item }) => {
          const owes = item.balance > 0.004;
          return (
            <Pressable style={styles.row} onPress={() => router.push(`/supplier-ledger?id=${item.id}`)} testID={`supplier-row-${item.id}`}>
              <View style={styles.avatar}><AppText style={styles.avatarText}>{item.name.trim().charAt(0).toUpperCase()}</AppText></View>
              <View style={{ flex: 1 }}>
                <AppText style={styles.name} numberOfLines={1}>{item.name}</AppText>
                {item.phone ? <AppText style={styles.sub}>{item.phone}</AppText> : null}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <AppText style={[styles.amount, { color: owes ? colors.error : colors.success }]}>{owes ? formatMoney(item.balance) : "₹0"}</AppText>
                <AppText style={[styles.status, { color: owes ? colors.error : colors.success }]}>{owes ? t("sup.balance") : t("sup.settled")}</AppText>
              </View>
            </Pressable>
          );
        }}
      />
      {canEdit && !adding ? (
        <Pressable style={[styles.fab, { bottom: insets.bottom + spacing.lg }]} onPress={() => setAdding(true)} testID="suppliers-fab">
          <Icon name="add" size={24} color={colors.onBrandPrimary} />
          <AppText style={styles.fabText}>{t("sup.add")}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  totalCard: { margin: spacing.lg, marginBottom: spacing.md, backgroundColor: colors.brandPrimary, borderRadius: radius.lg, padding: spacing.xl, gap: 2, ...shadow1 },
  totalLabel: { color: colors.onBrandPrimary, fontSize: 14, fontWeight: "700", opacity: 0.9 },
  totalValue: { color: colors.onBrandPrimary, fontSize: 34, fontWeight: "800" },
  addBox: { marginHorizontal: spacing.lg, marginBottom: spacing.md, gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg },
  list: { paddingHorizontal: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, ...shadow1 },
  avatar: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.brandSecondary, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.onBrandSecondary, fontWeight: "800", fontSize: 17 },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  amount: { fontSize: 17, fontWeight: "800" },
  status: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  fab: { position: "absolute", right: spacing.lg, flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.brandPrimary, paddingHorizontal: spacing.xl, height: 56, borderRadius: radius.pill, ...shadow1 },
  fabText: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 16 },
}));
