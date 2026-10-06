import { useEffect, useMemo, useState } from "react";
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
import { CustomerPicker } from "@/src/components/customer-picker";
import { useGate } from "@/src/hooks/useGate";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { PAYMENT_MODES } from "@/src/constants";
import { todayISO } from "@/src/utils/format";
import { makeStyles, spacing } from "@/src/theme";

export default function SaleForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;

  const { data: productsData } = useQuery({
    queryKey: ["products", ""],
    queryFn: () => api<{ items: any[] }>("/products"),
  });
  const { data: existing } = useQuery({
    queryKey: ["sales-one", id],
    queryFn: () => api<{ items: any[] }>("/sales?filter=custom&from=0000-01-01&to=9999-12-31").then((r) => r.items.find((x) => x.id === id)),
    enabled: isEdit,
  });

  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [productId, setProductId] = useState<string>("none");
  const [quantity, setQuantity] = useState("1");
  const [payment, setPayment] = useState<string>("cash");
  const [customer, setCustomer] = useState("");
  const { has } = useGate();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");

  useMemo(() => {
    if (existing && !loaded) {
      setAmount(String(existing.amount ?? ""));
      setDate(existing.date ?? todayISO());
      setProductId(existing.product_id ?? "none");
      setQuantity(existing.quantity != null ? String(existing.quantity) : "1");
      setPayment(existing.payment_mode ?? "cash");
      setCustomer(existing.customer_name ?? "");
      setCustomerId(existing.customer_id ?? null);
      setNote(existing.note ?? "");
      setLoaded(true);
    }
  }, [existing, loaded]);

  // Sales created from a bill are edited by deleting the bill and making a new one.
  useEffect(() => {
    if (existing?.bill_id) router.replace(`/bill-view?id=${existing.bill_id}`);
  }, [existing, router]);

  const selectedProduct = (productsData?.items ?? []).find((p) => p.id === productId);
  const qtyNum = parseFloat(quantity) || 0;
  const availableNow = selectedProduct ? selectedProduct.quantity + (existing?.product_id === productId ? existing?.quantity ?? 0 : 0) : 0;
  const lowStockWarn = !!selectedProduct && qtyNum > availableNow;

  const productOptions = [
    { value: "none", label: t("sales.no_product") },
    ...(productsData?.items ?? []).map((p) => ({ value: p.id, label: p.name })),
  ];

  const mutation = useMutation({
    mutationFn: () => {
      const body: any = {
        date,
        amount: parseFloat(amount),
        payment_mode: payment,
        product_id: productId === "none" ? null : productId,
        quantity: productId === "none" ? null : parseFloat(quantity) || null,
        customer_name: payment === "credit" ? null : customer.trim() || null,
        customer_id: customerId,
        note: note.trim() || null,
      };
      return isEdit ? api(`/sales/${id}`, { method: "PUT", body }) : api("/sales", { method: "POST", body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["reports"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.show(t("toast.saved"));
      router.back();
    },
    onError: (e: any) => {
      const d = String(e?.detail ?? "");
      if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else if (d.includes("insufficient_stock")) setFormError(t("stockwarn.insufficient"));
      else if (d.includes("customer_required")) setFormError(t("udhaar.required_for_credit"));
      else toast.show(`${t("toast.error")}${d ? " (" + d + ")" : ""}`, "error");
    },
  });

  const submit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) {
      setError(t("common.required"));
      return;
    }
    if (payment === "credit" && !customerId) {
      setFormError(t("udhaar.required_for_credit"));
      return;
    }
    setError("");
    setFormError("");
    mutation.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={isEdit ? t("sales.edit") : t("sales.add")} showBack />
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}
        bottomOffset={90}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.amountWrap}>
          <AppText style={styles.amountLabel}>{t("common.amount")}</AppText>
          <View style={styles.amountRow}>
            <AppText style={styles.rupee}>₹</AppText>
            <Input
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              keyboardType="decimal-pad"
              style={styles.amountInput}
              error={error}
              testID="sale-amount"
            />
          </View>
        </View>

        <Input label={t("common.date")} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" testID="sale-date" />

        <View style={styles.section}>
          <AppText style={styles.label}>{t("sales.product")}</AppText>
          <Chips options={productOptions} value={productId} onChange={setProductId} wrap testIDPrefix="sale-product" />
        </View>

        {productId !== "none" ? (
          <View style={{ gap: spacing.sm }}>
            <Input label={t("sales.quantity")} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" testID="sale-quantity" />
            {lowStockWarn ? <AppText style={styles.warn}>{t("stockwarn.only_n", { n: availableNow })}</AppText> : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <AppText style={styles.label}>{t("sales.payment_mode")}</AppText>
          <Chips options={PAYMENT_MODES.map((m) => ({ value: m, label: t(`payment.${m}`) }))} value={payment} onChange={(v) => (v === "credit" && !has("udhaar") ? router.push("/plans?need=udhaar") : setPayment(v))} wrap testIDPrefix="sale-payment" />
        </View>

        {payment === "credit" ? (
          <View style={styles.section}>
            <AppText style={styles.label}>{t("udhaar.select")}</AppText>
            <CustomerPicker value={customerId} onChange={setCustomerId} required />
          </View>
        ) : (
          <Input label={`${t("sales.customer_name")} (${t("common.optional")})`} value={customer} onChangeText={setCustomer} testID="sale-customer" />
        )}
        <Input label={`${t("common.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="sale-note" />
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {formError ? <AppText style={styles.formError}>{formError}</AppText> : null}
        <Button label={t("sales.save")} onPress={submit} loading={mutation.isPending} testID="sale-submit" />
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
  formError: { color: colors.error, fontWeight: "700", fontSize: 14, marginBottom: spacing.sm },
  warn: { fontSize: 13, fontWeight: "700", color: colors.warning },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
