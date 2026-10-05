import { useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Input } from "@/src/components/ui/input";
import { ScreenHeader } from "@/src/components/ui/header";
import { EmptyState } from "@/src/components/ui/empty";
import { CustomersResp } from "@/src/components/customer-picker";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { formatMoney } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function Customers() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const [q, setQ] = useState("");

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["customers"],
    queryFn: () => api<CustomersResp>("/customers"),
  });

  const needle = q.trim().toLowerCase();
  const items = (data?.items ?? []).filter(
    (c) => !needle || c.name.toLowerCase().includes(needle) || (c.phone ?? "").includes(needle),
  );
  const owing = (data?.items ?? []).filter((c) => c.balance > 0.004).length;

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("udhaar.title")} showBack />
      <View style={styles.totalCard} testID="udhaar-total-card">
        <AppText style={styles.totalLabel}>{t("udhaar.total_pending")}</AppText>
        <AppText style={styles.totalValue}>{formatMoney(data?.total_outstanding ?? 0)}</AppText>
        <AppText style={styles.totalSub}>{t("udhaar.people_n", { n: owing })}</AppText>
      </View>
      {(data?.items.length ?? 0) > 5 ? (
        <View style={styles.searchWrap}>
          <Input value={q} onChangeText={setQ} placeholder={t("udhaar.search_ph")} testID="customers-search" />
        </View>
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 110 }]}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon="people-outline"
              title={t("udhaar.empty")}
              subtitle={t("udhaar.empty_sub")}
              actionLabel={canEdit ? t("udhaar.add_customer") : undefined}
              actionIcon="add"
              onAction={canEdit ? () => router.push("/customer-form") : undefined}
              testID="customers-empty"
            />
          )
        }
        renderItem={({ item }) => {
          const owes = item.balance > 0.004;
          const adv = item.balance < -0.004;
          const color = owes ? colors.error : adv ? colors.brandPrimary : colors.success;
          return (
            <Pressable style={styles.row} onPress={() => router.push(`/customer-ledger?id=${item.id}`)} testID={`customer-row-${item.id}`}>
              <View style={styles.avatar}>
                <AppText style={styles.avatarText}>{item.name.trim().charAt(0).toUpperCase()}</AppText>
              </View>
              <View style={{ flex: 1 }}>
                <AppText style={styles.name} numberOfLines={1}>{item.name}</AppText>
                {owes && (item as any).oldest_days != null ? (
                  <AppText style={styles.sub} numberOfLines={1}>{t("alerts.pending_since", { n: (item as any).oldest_days })}</AppText>
                ) : item.phone ? <AppText style={styles.sub} numberOfLines={1}>{item.phone}</AppText> : null}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <AppText style={[styles.amount, { color }]}>{owes || adv ? formatMoney(Math.abs(item.balance)) : "₹0"}</AppText>
                <AppText style={[styles.status, { color }]}>
                  {owes ? t("udhaar.pending") : adv ? t("udhaar.advance") : t("udhaar.settled")}
                </AppText>
              </View>
            </Pressable>
          );
        }}
      />
      {canEdit ? (
        <Pressable style={[styles.fab, { bottom: insets.bottom + spacing.lg }]} onPress={() => router.push("/customer-form")} testID="customers-fab">
          <Icon name="person-add" size={24} color={colors.onBrandPrimary} />
          <AppText style={styles.fabText}>{t("udhaar.add_customer")}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  totalCard: {
    margin: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: 2,
    ...shadow1,
  },
  totalLabel: { color: colors.onBrandPrimary, fontSize: 14, fontWeight: "700", opacity: 0.9 },
  totalValue: { color: colors.onBrandPrimary, fontSize: 34, fontWeight: "800" },
  totalSub: { color: colors.onBrandPrimary, fontSize: 13, opacity: 0.9 },
  searchWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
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
