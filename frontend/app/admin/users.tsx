import { useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { ScreenHeader } from "@/src/components/ui/header";
import { Button } from "@/src/components/ui/button";
import { Chips } from "@/src/components/ui/chips";
import { EmptyState } from "@/src/components/ui/empty";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { formatDate } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

const PLANS = ["trial", "basic", "standard", "pro"];

export default function AdminUsers() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();

  const { data, isLoading } = useQuery<any>({ queryKey: ["admin-users"], queryFn: () => api("/admin/users") });
  const [selected, setSelected] = useState<any | null>(null);
  const [plan, setPlan] = useState<string>("trial");

  const typeLabel = (ty: string) => {
    const k = `business_types.${ty}`;
    const l = t(k);
    return l === k ? ty : l;
  };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-users"] });
    qc.invalidateQueries({ queryKey: ["admin-stats"] });
  };

  const planMut = useMutation({
    mutationFn: (p: string) => api(`/admin/users/${selected.user_id}/plan`, { method: "PUT", body: { plan: p } }),
    onSuccess: () => {
      refresh();
      toast.show(t("toast.plan_updated"));
      setSelected(null);
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const extendMut = useMutation({
    mutationFn: (days: number) => api(`/admin/users/${selected.user_id}/extend-trial`, { method: "PUT", body: { days } }),
    onSuccess: () => {
      refresh();
      toast.show(t("toast.trial_extended"));
      setSelected(null);
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const open = (u: any) => {
    setSelected(u);
    setPlan(u.plan);
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("admin.users")} showBack />
      <FlatList
        data={data?.users ?? []}
        keyExtractor={(i) => i.user_id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xl }]}
        ListEmptyComponent={isLoading ? null : <EmptyState icon="people-outline" title={t("admin.no_users")} testID="admin-users-empty" />}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => open(item)} testID={`admin-user-${item.user_id}`}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText style={styles.name} numberOfLines={1}>
                {item.business_name}
              </AppText>
              <AppText style={styles.sub} numberOfLines={1}>
                {typeLabel(item.type)} · {item.email}
              </AppText>
              <AppText style={styles.meta}>
                {t("admin.signup")}: {formatDate(item.created_at)} · {t("admin.last_active")}: {item.last_active ? formatDate(item.last_active) : t("admin.never")}
              </AppText>
            </View>
            <View style={styles.rightCol}>
              <View style={styles.planBadge}>
                <AppText style={styles.planBadgeText}>{item.plan.toUpperCase()}</AppText>
              </View>
              {item.plan === "trial" ? (
                <AppText style={[styles.daysLeft, { color: item.expired ? colors.error : colors.success }]}>
                  {item.expired ? t("admin.expired") : t("admin.days_left_n", { n: item.days_left })}
                </AppText>
              ) : null}
            </View>
          </Pressable>
        )}
      />

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <Pressable style={styles.backdrop} onPress={() => setSelected(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} onPress={() => {}}>
            <View style={styles.handle} />
            <AppText style={styles.sheetTitle}>{selected?.business_name}</AppText>
            <AppText style={styles.sheetSub}>{selected?.email}</AppText>

            <AppText style={styles.label}>{t("admin.change_plan")}</AppText>
            <Chips options={PLANS.map((p) => ({ value: p, label: p.toUpperCase() }))} value={plan} onChange={setPlan} wrap testIDPrefix="admin-plan" />
            <Button label={t("toast.plan_updated")} small onPress={() => planMut.mutate(plan)} loading={planMut.isPending} testID="admin-save-plan" style={{ marginTop: spacing.sm }} />

            <AppText style={[styles.label, { marginTop: spacing.lg }]}>{t("admin.extend_trial")}</AppText>
            <View style={styles.extendRow}>
              {[7, 14, 30].map((d) => (
                <Button key={d} label={t("admin.extend_days", { days: d })} small variant="secondary" onPress={() => extendMut.mutate(d)} loading={extendMut.isPending} testID={`admin-extend-${d}`} style={{ flex: 1 }} />
              ))}
            </View>

            <Pressable style={styles.close} onPress={() => setSelected(null)} testID="admin-close-sheet">
              <AppText style={styles.closeText}>{t("common.close")}</AppText>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  list: { padding: spacing.lg, gap: spacing.sm, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, ...shadow1 },
  name: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 13, color: colors.muted },
  meta: { fontSize: 11, color: colors.muted },
  rightCol: { alignItems: "flex-end", gap: spacing.xs },
  planBadge: { backgroundColor: colors.brandTertiary, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  planBadgeText: { fontSize: 11, fontWeight: "800", color: colors.onBrandTertiary },
  daysLeft: { fontSize: 12, fontWeight: "700" },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surfaceSecondary, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.xl, gap: spacing.sm },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong, marginBottom: spacing.sm },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  sheetSub: { fontSize: 14, color: colors.muted, marginBottom: spacing.md },
  label: { fontSize: 14, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.xs },
  extendRow: { flexDirection: "row", gap: spacing.sm },
  close: { marginTop: spacing.lg, alignItems: "center", paddingVertical: spacing.md },
  closeText: { fontSize: 15, fontWeight: "700", color: colors.muted },
}));
