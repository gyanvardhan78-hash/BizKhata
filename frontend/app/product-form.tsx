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
import { useProfile } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { UNITS } from "@/src/constants";
import { makeStyles, spacing } from "@/src/theme";

export default function ProductForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: profile } = useProfile();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;

  const settings = profile?.business?.settings ?? { batch_enabled: false, expiry_enabled: false };

  const { data: products } = useQuery({
    queryKey: ["products", ""],
    queryFn: () => api<{ items: any[] }>("/products"),
  });
  const existing = isEdit ? products?.items.find((p) => p.id === id) : undefined;

  const [name, setName] = useState("");
  const [unit, setUnit] = useState<string>("pcs");
  const [purchase, setPurchase] = useState("");
  const [selling, setSelling] = useState("");
  const [qty, setQty] = useState("");
  const [lowLevel, setLowLevel] = useState("");
  const [batch, setBatch] = useState("");
  const [expiry, setExpiry] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useMemo(() => {
    if (existing && !loaded) {
      setName(existing.name ?? "");
      setUnit(existing.unit ?? "pcs");
      setPurchase(String(existing.purchase_price ?? ""));
      setSelling(String(existing.selling_price ?? ""));
      setQty(String(existing.quantity ?? ""));
      setLowLevel(String(existing.low_stock_level ?? ""));
      setBatch(existing.batch_number ?? "");
      setExpiry(existing.expiry_date ?? "");
      setLoaded(true);
    }
  }, [existing, loaded]);

  const mutation = useMutation({
    mutationFn: () => {
      const body: any = {
        name: name.trim(),
        unit,
        purchase_price: parseFloat(purchase) || 0,
        selling_price: parseFloat(selling) || 0,
        quantity: parseFloat(qty) || 0,
        low_stock_level: parseFloat(lowLevel) || 0,
        batch_number: settings.batch_enabled ? batch.trim() || null : null,
        expiry_date: settings.expiry_enabled ? expiry.trim() || null : null,
      };
      return isEdit ? api(`/products/${id}`, { method: "PUT", body }) : api("/products", { method: "POST", body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.show(t("toast.saved"));
      router.back();
    },
    onError: (e: any) => {
      const d = String(e?.detail ?? "");
      if (d.startsWith("product_limit")) toast.show(t("stock.limit_reached", { limit: d.split(":")[1] ?? "100" }), "error");
      else if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else toast.show(t("toast.error"), "error");
    },
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("common.required"));
      return;
    }
    setError("");
    mutation.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={isEdit ? t("stock.edit_product") : t("stock.add_product")} showBack />
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}
        bottomOffset={90}
        showsVerticalScrollIndicator={false}
      >
        <Input label={t("stock.name")} value={name} onChangeText={setName} error={error} testID="product-name" />

        <View style={styles.section}>
          <AppText style={styles.label}>{t("stock.unit")}</AppText>
          <Chips options={UNITS.map((u) => ({ value: u, label: t(`units.${u}`) }))} value={unit} onChange={setUnit} wrap testIDPrefix="product-unit" />
        </View>

        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <Input label={t("stock.purchase_price")} value={purchase} onChangeText={setPurchase} keyboardType="decimal-pad" testID="product-purchase" />
          </View>
          <View style={{ flex: 1 }}>
            <Input label={t("stock.selling_price")} value={selling} onChangeText={setSelling} keyboardType="decimal-pad" testID="product-selling" />
          </View>
        </View>

        <View style={styles.twoCol}>
          <View style={{ flex: 1 }}>
            <Input label={t("stock.quantity")} value={qty} onChangeText={setQty} keyboardType="decimal-pad" testID="product-quantity" />
          </View>
          <View style={{ flex: 1 }}>
            <Input label={t("stock.low_stock_level")} value={lowLevel} onChangeText={setLowLevel} keyboardType="decimal-pad" testID="product-low" />
          </View>
        </View>

        {settings.batch_enabled ? (
          <Input label={`${t("stock.batch_number")} (${t("common.optional")})`} value={batch} onChangeText={setBatch} testID="product-batch" />
        ) : null}
        {settings.expiry_enabled ? (
          <Input label={`${t("stock.expiry_date")} (${t("common.optional")})`} value={expiry} onChangeText={setExpiry} placeholder="YYYY-MM-DD" testID="product-expiry" />
        ) : null}
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label={t("stock.save")} onPress={submit} loading={mutation.isPending} testID="product-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  section: { gap: spacing.md },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  twoCol: { flexDirection: "row", gap: spacing.md },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
