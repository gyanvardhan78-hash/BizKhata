import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { monthTitle } from "@/src/utils/reportPdf";
import { formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Row = { category: string; limit: number | null; spent: number; percent: number | null; remaining: number | null; status: "ok" | "warn" | "over" | "none" };
type Budget = { month: string; total: Row; categories: Row[]; has_budget: boolean; limits: { monthly_total: number | null; categories: Record<string, number> } };

const shiftMonth = (m: string, delta: number) => {
  const d = new Date(Date.UTC(parseInt(m.slice(0, 4), 10), parseInt(m.slice(5), 10) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export default function BudgetScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: profile } = useProfile();
  const canEdit = profile?.can_edit !== false;
  const thisMonth = todayISO().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [editing, setEditing] = useState(false);
  const [totalText, setTotalText] = useState("");
  const [catText, setCatText] = useState<Record<string, string>>({});

  const { data } = useQuery({ queryKey: ["budget", month], queryFn: () => api<Budget>(`/budget?month=${month}`) });
  const { data: cats } = useQuery({ queryKey: ["categories"], queryFn: () => api<{ default: string[]; custom: string[] }>("/categories") });

  const label = (c: string) => { const k = `categories.${c}`; const l = t(k); return l === k ? c : l; };
  const color = (s: Row["status"]) => (s === "over" ? colors.error : s === "warn" ? colors.warning : s === "ok" ? colors.success : colors.muted);

  // all categories a limit can be set for: the standard ones, your own, and any that already have spending or a limit
  const allCats = Array.from(new Set([...(cats?.default ?? []), ...(cats?.custom ?? []), ...(data?.categories.map((r) => r.category) ?? [])]));

  useEffect(() => {
    if (!editing || !data) return;
    setTotalText(data.limits.monthly_total ? String(data.limits.monthly_total) : "");
    const init: Record<string, string> = {};
    allCats.forEach((c) => { init[c] = data.limits.categories[c] ? String(data.limits.categories[c]) : ""; });
    setCatText(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const save = useMutation({
    mutationFn: () => {
      const categories: Record<string, number> = {};
      Object.entries(catText).forEach(([k, v]) => { const n = parseFloat(v); if (!isNaN(n) && n > 0) categories[k] = n; });
      const total = parseFloat(totalText);
      return api("/budget", { method: "PUT", body: { monthly_total: isNaN(total) || total <= 0 ? null : total, categories } });
    },
    onSuccess: () => {
      ["budget", "alerts"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setEditing(false);
      toast.show(t("budget.saved"));
    },
    onError: (e: any) => toast.show(`${t("toast.error")}${e?.detail ? " (" + e.detail + ")" : ""}`, "error"),
  });

  const Bar = ({ row }: { row: Row }) => (
    <View style={styles.barTrack}>
      <View style={[styles.barFill, { width: `${Math.min(row.percent ?? 0, 100)}%`, backgroundColor: color(row.status) }]} />
    </View>
  );
  const statusText = (r: Row) =>
    r.status === "over" ? t("budget.over_by", { amount: formatMoney(Math.abs(r.remaining ?? 0)) })
    : r.status === "none" ? t("budget.no_limit")
    : t("budget.left", { amount: formatMoney(r.remaining ?? 0) });

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("budget.title")} showBack />
      <View style={styles.monthBar}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} style={styles.arrow} testID="budget-prev"><Icon name="chevron-back" size={24} color={colors.onSurface} /></Pressable>
        <AppText style={styles.monthText}>{monthTitle(month, t)}</AppText>
        <Pressable onPress={() => month < thisMonth && setMonth(shiftMonth(month, 1))} style={[styles.arrow, month >= thisMonth && { opacity: 0.3 }]} testID="budget-next"><Icon name="chevron-forward" size={24} color={colors.onSurface} /></Pressable>
      </View>

      {editing ? (
        <KeyboardAwareScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 120 }]} bottomOffset={90} keyboardShouldPersistTaps="handled">
          <AppText style={styles.help}>{t("budget.edit_help")}</AppText>
          <Input label={t("budget.total_limit")} value={totalText} onChangeText={setTotalText} keyboardType="decimal-pad" placeholder="0" testID="budget-total-input" />
          <AppText style={styles.section}>{t("budget.by_category")}</AppText>
          {allCats.map((c) => (
            <Input key={c} label={label(c)} value={catText[c] ?? ""} onChangeText={(v) => setCatText((p) => ({ ...p, [c]: v }))} keyboardType="decimal-pad" placeholder={t("budget.no_limit")} testID={`budget-input-${c}`} />
          ))}
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <Button label={t("common.cancel")} variant="secondary" onPress={() => setEditing(false)} style={{ flex: 1 }} />
            <Button label={t("common.save")} onPress={() => save.mutate()} loading={save.isPending} style={{ flex: 1 }} testID="budget-save" />
          </View>
        </KeyboardAwareScrollView>
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
          {data ? (
            <>
              <View style={styles.hero} testID="budget-total-card">
                <AppText style={styles.muted}>{t("budget.total_limit")}</AppText>
                <AppText style={styles.heroValue}>{formatMoney(data.total.spent)}{data.total.limit ? <AppText style={styles.heroOf}>  / {formatMoney(data.total.limit)}</AppText> : null}</AppText>
                {data.total.limit ? <Bar row={data.total} /> : null}
                <AppText style={[styles.statusLine, { color: color(data.total.status) }]}>{statusText(data.total)}</AppText>
              </View>
              {!data.has_budget ? <AppText style={styles.muted}>{t("budget.empty")}</AppText> : null}
              {data.categories.map((r) => (
                <View key={r.category} style={styles.card} testID={`budget-row-${r.category}`}>
                  <View style={styles.rowTop}>
                    <AppText style={styles.name}>{label(r.category)}</AppText>
                    <AppText style={styles.amount}>{formatMoney(r.spent)}{r.limit ? <AppText style={styles.muted}> / {formatMoney(r.limit)}</AppText> : null}</AppText>
                  </View>
                  {r.limit ? <Bar row={r} /> : null}
                  <AppText style={[styles.small, { color: color(r.status) }]}>{statusText(r)}</AppText>
                </View>
              ))}
              {canEdit && month === thisMonth ? <Button label={t("budget.set_limits")} icon="create-outline" onPress={() => setEditing(true)} testID="budget-edit" /> : null}
              {canEdit && month !== thisMonth ? <AppText style={styles.muted}>{t("budget.limits_same")}</AppText> : null}
            </>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  monthBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg },
  arrow: { padding: spacing.md },
  monthText: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  scroll: { padding: spacing.lg, gap: spacing.md },
  muted: { fontSize: 13, color: colors.muted },
  help: { fontSize: 14, color: colors.muted },
  section: { fontSize: 16, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm },
  hero: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.xl, gap: spacing.sm, ...shadow1 },
  heroValue: { fontSize: 32, fontWeight: "800", color: colors.onSurface },
  heroOf: { fontSize: 18, fontWeight: "700", color: colors.muted },
  statusLine: { fontSize: 14, fontWeight: "800" },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface, flexShrink: 1 },
  amount: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  small: { fontSize: 13, fontWeight: "700" },
  barTrack: { height: 10, borderRadius: 5, backgroundColor: colors.divider, overflow: "hidden" },
  barFill: { height: 10, borderRadius: 5 },
}));
