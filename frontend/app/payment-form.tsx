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

export default function PaymentForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { customer_id } = useLocalSearchParams<{ customer_id: string }>();

  const { data } = useQuery({
    queryKey: ["ledger", customer_id],
    queryFn: () => api<{ customer: { name: string }; balance: number }>(`/customers/${customer_id}/ledger`),
    enabled: !!customer_id,
  });
  const pending = data?.balance ?? 0;

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [mode, setMode] = useState("cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (data && !prefilled) {
      setPrefilled(true);
      if (data.balance > 0) setAmount(String(data.balance));
    }
  }, [data, prefilled]);

  const save = useMutation({
    mutationFn: () =>
      api(`/customers/${customer_id}/payments`, {
        method: "POST",
        body: { date, amount: parseFloat(amount), payment_mode: mode, note: note.trim() || null },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger", customer_id] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.show(t("udhaar.payment_saved"));
      router.back();
    },
    onError: (e: any) => {
      const d = String(e?.detail ?? "");
      if (d.includes("exceeds_balance")) setError(t("udhaar.exceeds"));
      else if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else toast.show(`${t("toast.error")}${d ? " (" + d + ")" : ""}`, "error");
    },
  });

  const submit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) return setError(t("common.required"));
    if (amt > pending + 0.004) return setError(t("udhaar.exceeds"));
    setError("");
    save.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("udhaar.receive")} subtitle={data?.customer.name} showBack />
      <KeyboardAwareScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]} bottomOffset={90} showsVerticalScrollIndicator={false}>
        <View style={styles.pendingBox}>
          <AppText style={styles.pendingLabel}>{t("udhaar.pending_now")}</AppText>
          <AppText style={styles.pendingValue}>{formatMoney(Math.max(pending, 0))}</AppText>
        </View>
        <View style={styles.amountWrap}>
          <AppText style={styles.label}>{t("common.amount")}</AppText>
          <View style={styles.amountRow}>
            <AppText style={styles.rupee}>₹</AppText>
            <Input value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" style={styles.amountInput} error={error} testID="payment-amount" />
          </View>
        </View>
        <Input label={t("common.date")} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" testID="payment-date" />
        <View style={{ gap: spacing.md }}>
          <AppText style={styles.label}>{t("sales.payment_mode")}</AppText>
          <Chips options={["cash", "upi", "card"].map((m) => ({ value: m, label: t(`payment.${m}`) }))} value={mode} onChange={setMode} wrap testIDPrefix="payment-mode" />
        </View>
        <Input label={`${t("common.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="payment-note" />
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label={t("udhaar.receive")} onPress={submit} loading={save.isPending} testID="payment-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  pendingBox: { backgroundColor: colors.surfaceSecondary, borderRadius: 12, padding: spacing.lg, gap: 2 },
  pendingLabel: { fontSize: 13, color: colors.muted, fontWeight: "700" },
  pendingValue: { fontSize: 26, fontWeight: "800", color: colors.error },
  amountWrap: { gap: spacing.sm },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  amountRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  rupee: { fontSize: 34, fontWeight: "800", color: colors.onSurface, marginTop: 6 },
  amountInput: { flex: 1, fontSize: 30, fontWeight: "800", minHeight: 64 },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
