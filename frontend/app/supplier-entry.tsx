import { useEffect, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Chips } from "@/src/components/ui/chips";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, spacing } from "@/src/theme";

export default function SupplierEntry() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { supplier_id, type } = useLocalSearchParams<{ supplier_id: string; type: "purchase" | "payment" }>();
  const isPay = type === "payment";

  const { data } = useQuery({
    queryKey: ["supplier-ledger", supplier_id],
    queryFn: () => api<{ supplier: { name: string }; balance: number }>(`/suppliers/${supplier_id}/ledger`),
    enabled: !!supplier_id,
  });
  const owed = data?.balance ?? 0;

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState("cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (isPay && data && !prefilled) { setPrefilled(true); if (data.balance > 0) setAmount(String(data.balance)); }
  }, [data, prefilled, isPay]);

  const save = useMutation({
    mutationFn: () => api(`/suppliers/${supplier_id}/entries`, { method: "POST", body: { type, date, amount: parseFloat(amount), payment_mode: mode, note: note.trim() || null } }),
    onSuccess: () => {
      ["supplier-ledger", "suppliers", "expenses", "dashboard", "monthly", "cashflow", "alerts", "reports"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.show(t("sup.saved"));
      router.back();
    },
    onError: (e: any) => {
      const d = String(e?.detail ?? "");
      if (d.includes("exceeds_balance")) setError(t("sup.exceeds"));
      else if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else toast.show(`${t("toast.error")}${d ? " (" + d + ")" : ""}`, "error");
    },
  });
  const submit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) return setError(t("common.required"));
    if (isPay && amt > owed + 0.004) return setError(t("sup.exceeds"));
    setError("");
    save.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={isPay ? t("sup.pay") : t("sup.purchase")} subtitle={data?.supplier.name} showBack />
      <KeyboardAwareScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]} bottomOffset={90} showsVerticalScrollIndicator={false}>
        {isPay ? (
          <View style={styles.box}><AppText style={styles.muted}>{t("sup.balance")}</AppText><AppText style={styles.owed}>{formatMoney(Math.max(owed, 0))}</AppText></View>
        ) : (
          <AppText style={styles.muted}>{t("sup.note_help")}</AppText>
        )}
        <Input label={t("common.amount")} value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" error={error} testID="supplier-amount" />
        <Input label={t("common.date")} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" testID="supplier-date" />
        {isPay ? (
          <View style={{ gap: spacing.md }}>
            <AppText style={styles.label}>{t("sales.payment_mode")}</AppText>
            <Chips options={["cash", "upi", "card"].map((m) => ({ value: m, label: t(`payment.${m}`) }))} value={mode} onChange={setMode} wrap testIDPrefix="supplier-mode" />
          </View>
        ) : null}
        <Input label={`${t("common.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="supplier-note" />
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label={isPay ? t("sup.pay") : t("sup.purchase")} onPress={submit} loading={save.isPending} testID="supplier-entry-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  box: { backgroundColor: colors.surfaceSecondary, borderRadius: 12, padding: spacing.lg, gap: 2 },
  muted: { fontSize: 13, color: colors.muted },
  owed: { fontSize: 26, fontWeight: "800", color: colors.error },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
