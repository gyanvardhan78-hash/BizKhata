import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Chips } from "@/src/components/ui/chips";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { CustomerPicker } from "@/src/components/customer-picker";
import { BarcodeScannerModal, ScanResult } from "@/src/components/barcode-scanner";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { useProfile } from "@/src/hooks/useProfile";
import { useGate } from "@/src/hooks/useGate";
import { PAYMENT_MODES } from "@/src/constants";
import { formatMoney, todayISO } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Product = { id: string; name: string; unit: string; selling_price: number; quantity: number; barcode?: string | null };
type Item = { key: string; product_id: string | null; name: string; unit: string | null; quantity: string; price: string; gst_rate: string };

let keyCounter = 0;
const newKey = () => `item-${Date.now()}-${keyCounter++}`;
const num = (s: string) => {
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
};

export default function BillForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const params = useLocalSearchParams<{ customer_id?: string }>();

  const { data: productsData } = useQuery({
    queryKey: ["products", ""],
    queryFn: () => api<{ items: Product[] }>("/products"),
  });
  const products = productsData?.items ?? [];
  const productById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);

  const [items, setItems] = useState<Item[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(params.customer_id ?? null);
  const [discount, setDiscount] = useState("");
  const [payment, setPayment] = useState<string>(params.customer_id ? "credit" : "cash");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [picker, setPicker] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scannedCount, setScannedCount] = useState(0);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const addProduct = (p: Product) => {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.product_id === p.id);
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = { ...copy[i], quantity: String(num(copy[i].quantity) + 1) };
        return copy;
      }
      return [...prev, { key: newKey(), product_id: p.id, name: p.name, unit: p.unit, quantity: "1", price: String(p.selling_price ?? 0), gst_rate: "0" }];
    });
    setPicker(false);
    setSearch("");
    setError("");
  };
  const addCustom = () => {
    setItems((prev) => [...prev, { key: newKey(), product_id: null, name: "", unit: null, quantity: "1", price: "", gst_rate: "0" }]);
    setPicker(false);
    setError("");
  };
  const patch = (key: string, p: Partial<Item>) => setItems((prev) => prev.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const remove = (key: string) => setItems((prev) => prev.filter((x) => x.key !== key));
  const step = (key: string, delta: number) =>
    setItems((prev) => prev.map((x) => (x.key === key ? { ...x, quantity: String(Math.max(1, Math.round((num(x.quantity) + delta) * 1000) / 1000)) } : x)));

  // Called for every barcode the camera reads while the scanner is open.
  const onScan = (code: string): ScanResult => {
    const p = products.find((x) => (x.barcode ?? "") === code);
    if (!p) return { ok: false, text: `${t("scan.not_found")}: ${code}`, code };
    addProduct(p);
    setScanOpen(true); // addProduct closes the stock picker only; keep the camera open
    setScannedCount((n) => n + 1);
    return { ok: true, text: t("scan.added", { name: p.name }) };
  };

  // GST: the server works out the tax with the same maths it uses when saving, so what you see is what is saved.
  const { data: profileData } = useProfile();
  const { has: hasFeature } = useGate();
  const gstOn = !!(profileData?.business as any)?.gst?.enabled && hasFeature("gst");
  const [preview, setPreview] = useState<any>(null);
  const itemsKey = JSON.stringify(items);
  useEffect(() => {
    if (!gstOn || items.length === 0) { setPreview(null); return; }
    const id = setTimeout(async () => {
      try {
        setPreview(await api("/gst/preview", { method: "POST", body: {
          items: items.map((i) => ({ product_id: i.product_id, quantity: num(i.quantity), price: num(i.price), gst_rate: i.product_id ? null : parseFloat(i.gst_rate) || 0 })),
          discount: num(discount), customer_id: customerId } }));
      } catch { setPreview(null); }
    }, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, discount, customerId, gstOn]);

  const subtotal = items.reduce((sum, i) => sum + num(i.quantity) * num(i.price), 0);
  const disc = num(discount);
  const localTotal = Math.round((subtotal - disc) * 100) / 100;
  const total = gstOn && preview ? preview.totals.total : localTotal;

  const needByProduct: Record<string, number> = {};
  items.forEach((i) => {
    if (i.product_id) needByProduct[i.product_id] = (needByProduct[i.product_id] ?? 0) + num(i.quantity);
  });

  const needle = search.trim().toLowerCase();
  const pickList = products.filter((p) => !needle || p.name.toLowerCase().includes(needle)).slice(0, 25);

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>("/bills", {
        method: "POST",
        body: {
          date,
          items: items.map((i) => ({ product_id: i.product_id, name: i.name.trim(), unit: i.unit, quantity: num(i.quantity), price: num(i.price), gst_rate: i.product_id ? null : parseFloat(i.gst_rate) || 0 })),
          discount: disc,
          payment_mode: payment,
          customer_id: customerId,
          note: note.trim() || null,
        },
      }),
    onSuccess: (bill) => {
      ["sales", "dashboard", "products", "reports", "customers", "ledger"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.show(t("bill.saved"));
      router.replace(`/bill-view?id=${bill.id}`);
    },
    onError: (e: any) => {
      const d = String(e?.detail ?? "");
      if (d.includes("insufficient_stock")) setError(t("stockwarn.insufficient"));
      else if (d.includes("customer_required")) setError(t("udhaar.required_for_credit"));
      else if (d.includes("discount_too_high")) setError(t("bill.discount_high"));
      else if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
      else toast.show(`${t("toast.error")}${d ? " (" + d + ")" : ""}`, "error");
    },
  });

  const submit = () => {
    if (items.length === 0) return setError(t("bill.no_items"));
    if (items.some((i) => !i.name.trim() || num(i.quantity) <= 0)) return setError(t("bill.fix_items"));
    if (disc > subtotal + 0.004) return setError(t("bill.discount_high"));
    if (total <= 0) return setError(t("bill.fix_items"));
    if (payment === "credit" && !customerId) return setError(t("udhaar.required_for_credit"));
    setError("");
    save.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("bill.new")} showBack />
      <BarcodeScannerModal
        visible={scanOpen}
        onClose={() => setScanOpen(false)}
        onCode={onScan}
        continuous
        onUnknown={(code) => router.push(`/product-form?barcode=${encodeURIComponent(code)}`)}
        footer={t("scan.scanned_n", { n: scannedCount })}
      />
      <KeyboardAwareScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 140 }]} bottomOffset={90} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* Items */}
        <AppText style={styles.label}>{t("bill.items")}</AppText>
        {items.length === 0 ? <AppText style={styles.empty}>{t("bill.empty_cart")}</AppText> : null}
        {items.map((it) => {
          const p = it.product_id ? productById[it.product_id] : undefined;
          const short = p && (needByProduct[p.id] ?? 0) > p.quantity;
          return (
            <View key={it.key} style={styles.itemCard} testID={`bill-item-${it.key}`}>
              <View style={styles.itemTop}>
                {it.product_id ? (
                  <AppText style={styles.itemName} numberOfLines={2}>{it.name}</AppText>
                ) : (
                  <Input value={it.name} onChangeText={(v) => patch(it.key, { name: v })} placeholder={t("bill.item_name")} style={{ flex: 1 }} testID="bill-custom-name" />
                )}
                <Pressable onPress={() => remove(it.key)} hitSlop={8} style={styles.removeBtn} testID={`bill-remove-${it.key}`}>
                  <Icon name="close-circle" size={24} color={colors.error} />
                </Pressable>
              </View>
              {gstOn && !it.product_id ? (
                <Chips options={["0", "5", "12", "18", "28"].map((r) => ({ value: r, label: `${t("gst.item_rate")} ${r}%` }))} value={it.gst_rate} onChange={(v) => patch(it.key, { gst_rate: v })} wrap testIDPrefix="bill-item-gst" />
              ) : null}
              <View style={styles.itemRow}>
                <View style={{ flex: 1.4 }}>
                  <AppText style={styles.lineTotalLabel}>{t("bill.qty")}</AppText>
                  <View style={styles.stepper}>
                    <Pressable onPress={() => step(it.key, -1)} style={styles.stepBtn} testID="bill-qty-minus"><Icon name="remove" size={20} color={colors.onSurface} /></Pressable>
                    <Input value={it.quantity} onChangeText={(v) => patch(it.key, { quantity: v })} keyboardType="decimal-pad" style={styles.stepInput} testID="bill-qty" />
                    <Pressable onPress={() => step(it.key, 1)} style={styles.stepBtn} testID="bill-qty-plus"><Icon name="add" size={20} color={colors.onSurface} /></Pressable>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Input label={t("bill.price")} value={it.price} onChangeText={(v) => patch(it.key, { price: v })} keyboardType="decimal-pad" testID="bill-price" />
                </View>
                <View style={styles.lineTotalWrap}>
                  <AppText style={styles.lineTotalLabel}>{t("bill.amount")}</AppText>
                  <AppText style={styles.lineTotal}>{formatMoney(num(it.quantity) * num(it.price))}</AppText>
                </View>
              </View>
              {short ? <AppText style={styles.warn}>{t("stockwarn.only_n", { n: p!.quantity })}</AppText> : null}
            </View>
          );
        })}

        {picker ? (
          <View style={styles.pickerBox}>
            <Input value={search} onChangeText={setSearch} placeholder={t("bill.search_ph")} testID="bill-product-search" />
            {pickList.length === 0 ? <AppText style={styles.empty}>{t("bill.no_products")}</AppText> : null}
            {pickList.map((p) => (
              <Pressable key={p.id} style={styles.pickRow} onPress={() => addProduct(p)} testID={`bill-pick-${p.id}`}>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.pickName} numberOfLines={1}>{p.name}</AppText>
                  <AppText style={styles.pickSub}>{p.quantity} {p.unit}</AppText>
                </View>
                <AppText style={styles.pickPrice}>{formatMoney(p.selling_price ?? 0)}</AppText>
              </Pressable>
            ))}
            <Button label={t("common.close")} variant="ghost" small onPress={() => setPicker(false)} />
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
          <Button label={t("scan.title")} icon="barcode-outline" onPress={() => { setScannedCount(0); setScanOpen(true); }} testID="bill-scan" />
          <View style={styles.addRow}>
            <Button label={t("bill.from_stock")} icon="cube-outline" variant="secondary" onPress={() => setPicker(true)} style={{ flex: 1 }} testID="bill-add-stock" />
            <Button label={t("bill.other_item")} icon="add" variant="secondary" onPress={addCustom} style={{ flex: 1 }} testID="bill-add-custom" />
          </View>
          </View>
        )}

        {/* Customer */}
        <View style={{ gap: spacing.md }}>
          <AppText style={styles.label}>{`${t("bill.customer")}${payment === "credit" ? "" : ` (${t("common.optional")})`}`}</AppText>
          <CustomerPicker value={customerId} onChange={setCustomerId} required={payment === "credit"} />
        </View>

        {/* Payment */}
        <View style={{ gap: spacing.md }}>
          <AppText style={styles.label}>{t("sales.payment_mode")}</AppText>
          <Chips options={PAYMENT_MODES.map((m) => ({ value: m, label: t(`payment.${m}`) }))} value={payment} onChange={setPayment} wrap testIDPrefix="bill-payment" />
        </View>

        <Input label={`${t("bill.discount")} (${t("common.optional")})`} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" placeholder="0" testID="bill-discount" />
        <Input label={t("common.date")} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" testID="bill-date" />
        <Input label={`${t("common.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="bill-note" />
      </KeyboardAwareScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {error ? <AppText style={styles.error}>{error}</AppText> : null}
        {gstOn && preview && preview.scheme === "regular" ? (
          <View style={styles.taxBox} testID="bill-tax-preview">
            <AppText style={styles.taxLine}>{t("gst.taxable")}: {formatMoney(preview.totals.taxable)}</AppText>
            <AppText style={styles.taxLine}>
              {preview.inter_state ? `${t("gst.igst")}: ${formatMoney(preview.totals.igst)}` : `${t("gst.cgst")}: ${formatMoney(preview.totals.cgst)}  ·  ${t("gst.sgst")}: ${formatMoney(preview.totals.sgst)}`}
            </AppText>
          </View>
        ) : null}
        <View style={styles.totalRow}>
          <View>
            {disc > 0 ? <AppText style={styles.subtotalText}>{t("bill.subtotal")}: {formatMoney(subtotal)}  ·  {t("bill.discount")}: -{formatMoney(disc)}</AppText> : null}
            <AppText style={styles.totalLabel}>{t("bill.total")}</AppText>
          </View>
          <AppText style={styles.totalValue} testID="bill-total">{formatMoney(Math.max(total, 0))}</AppText>
        </View>
        <Button label={t("bill.save")} onPress={submit} loading={save.isPending} testID="bill-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  empty: { color: colors.muted, fontSize: 14 },
  itemCard: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, gap: spacing.md, ...shadow1 },
  itemTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  itemName: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.onSurface },
  removeBtn: { padding: spacing.xs },
  itemRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-end" },
  lineTotalWrap: { minWidth: 84, alignItems: "flex-end", paddingBottom: 16 },
  lineTotalLabel: { fontSize: 12, color: colors.muted, fontWeight: "700" },
  lineTotal: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepBtn: { width: 36, height: 44, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandSecondary },
  stepInput: { flex: 1, textAlign: "center", paddingHorizontal: 4 },
  taxBox: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.sm, padding: spacing.sm, gap: 2 },
  taxLine: { fontSize: 12, color: colors.muted, fontWeight: "700" },
  warn: { color: colors.warning, fontWeight: "700", fontSize: 13 },
  addRow: { flexDirection: "row", gap: spacing.md },
  pickerBox: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  pickName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  pickSub: { fontSize: 12, color: colors.muted },
  pickPrice: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary },
  footer: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
  error: { color: colors.error, fontWeight: "700", fontSize: 14 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  subtotalText: { fontSize: 12, color: colors.muted },
  totalLabel: { fontSize: 15, fontWeight: "700", color: colors.muted },
  totalValue: { fontSize: 28, fontWeight: "800", color: colors.onSurface },
}));
