import { useMemo, useState } from "react";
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
import { PAYMENT_MODES } from "@/src/constants";
import { todayISO } from "@/src/utils/format";
import { makeStyles, spacing } from "@/src/theme";

export default function ExpenseForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;

  const { data: cats } = useQuery({
    queryKey: ["categories"],
    queryFn: () => api<{ default: string[]; custom: string[] }>("/categories"),
  });
  const { data: existing } = useQuery({
    queryKey: ["expenses-one", id],
    queryFn: () =>
      api<{ items: any[] }>("/expenses?filter=custom&from=0000-01-01&to=9999-12-31").then((r) => r.items.find((x) => x.id === id)),
    enabled: isEdit,
  });

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [category, setCategory] = useState<string | null>(null);
  const [payment, setPayment] = useState<string>("cash");
  const [note, setNote] = useState("");
  const [newCat, setNewCat] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useMemo(() => {
    if (existing && !loaded) {
      setAmount(String(existing.amount ?? ""));
      setDate(existing.date ?? todayISO());
      setCategory(existing.category ?? null);
      setPayment(existing.payment_mode ?? "cash");
      setNote(existing.note ?? "");
      setLoaded(true);
    }
  }, [existing, loaded]);

  const catLabel = (c: string) => {
    const key = `categories.${c}`;
    const label = t(key);
    return label === key ? c : label;
  };
  const catOptions = [
    ...(cats?.default ?? []).map((c) => ({ value: c, label: catLabel(c) })),
    ...(cats?.custom ?? []).map((c) => ({ value: c, label: c })),
  ];

  const addCat = useMutation({
    mutationFn: () => api("/categories", { method: "POST", body: { name: newCat.trim() } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["categories"] });
      setCategory(newCat.trim());
      setNewCat("");
      toast.show(t("toast.category_added"));
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const mutation = useMutation({
    mutationFn: () => {
      const body: any = { date, amount: parseFloat(amount), category, payment_mode: payment, note: note.trim() || null };
      return isEdit ? api(`/expenses/${id}`, { method: "PUT", body }) : api("/expenses", { method: "POST", body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["reports"] });
      toast.show(t("toast.saved"));
      router.back();
    },
    onError: (e: any) => {
      if (String(e?.detail).includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else toast.show(t("toast.error"), "error");
    },
  });

  const submit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0 || !category) {
      setError(t("common.required"));
      return;
    }
    setError("");
    mutation.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={isEdit ? t("expenses.edit") : t("expenses.add")} showBack />
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}
        bottomOffset={90}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.amountWrap}>
          <AppText style={styles.amountLabel}>{t("common.amount")}</AppText>
          <View style={styles.amountRow}>
            <AppText style={styles.rupee}>₹</AppText>
            <Input value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" style={styles.amountInput} error={error} testID="expense-amount" />
          </View>
        </View>

        <Input label={t("common.date")} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" testID="expense-date" />

        <View style={styles.section}>
          <AppText style={styles.label}>{t("expenses.category")}</AppText>
          <Chips options={catOptions} value={category} onChange={setCategory} wrap testIDPrefix="expense-category" />
          <View style={styles.addCatRow}>
            <View style={{ flex: 1 }}>
              <Input value={newCat} onChangeText={setNewCat} placeholder={t("expenses.new_category_ph")} testID="expense-new-category" />
            </View>
            <Button label={t("common.add")} small variant="secondary" onPress={() => newCat.trim() && addCat.mutate()} loading={addCat.isPending} testID="expense-add-category" />
          </View>
        </View>

        <View style={styles.section}>
          <AppText style={styles.label}>{t("sales.payment_mode")}</AppText>
          <Chips options={PAYMENT_MODES.map((m) => ({ value: m, label: t(`payment.${m}`) }))} value={payment} onChange={setPayment} wrap testIDPrefix="expense-payment" />
        </View>

        <Input label={`${t("common.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="expense-note" />
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label={t("expenses.save")} onPress={submit} loading={mutation.isPending} testID="expense-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  amountWrap: { gap: spacing.sm },
  amountLabel: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  amountRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  rupee: { fontSize: 34, fontWeight: "800", color: colors.onSurface, marginTop: 6 },
  amountInput: { flex: 1, fontSize: 30, fontWeight: "800", minHeight: 64 },
  section: { gap: spacing.md },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  addCatRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
