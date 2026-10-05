import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Chips } from "@/src/components/ui/chips";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, spacing } from "@/src/theme";

export type CustomerRow = {
  id: string;
  name: string;
  phone?: string | null;
  note?: string | null;
  credit_total: number;
  paid_total: number;
  balance: number;
};
export type CustomersResp = { items: CustomerRow[]; count: number; total_outstanding: number };

type Props = {
  value: string | null;
  onChange: (id: string | null) => void;
  required?: boolean;
};

// Pick an existing customer or add a new one right here (used by Sale and Bill forms).
export function CustomerPicker({ value, onChange, required }: Props) {
  const styles = useStyles();
  const { t } = useI18n();
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ["customers"], queryFn: () => api<CustomersResp>("/customers") });

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [search, setSearch] = useState("");

  const create = useMutation({
    mutationFn: () => api<CustomerRow>("/customers", { method: "POST", body: { name: name.trim(), phone: phone.trim() || null } }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      onChange(c.id);
      setAdding(false);
      setName("");
      setPhone("");
    },
    onError: (e: any) => toast.show(e?.detail === "customer_exists" ? t("udhaar.exists") : t("toast.error"), "error"),
  });

  const all = data?.items ?? [];
  const q = search.trim().toLowerCase();
  const filtered = all.filter((c) => !q || c.name.toLowerCase().includes(q));
  // keep the selected customer visible, and keep the list short
  const shown = [...filtered.slice(0, 12)];
  const selected = all.find((c) => c.id === value);
  if (selected && !shown.find((c) => c.id === selected.id)) shown.unshift(selected);

  const options = [
    ...(required ? [] : [{ value: "none", label: t("udhaar.walk_in") }]),
    ...shown.map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <View style={styles.wrap}>
      {all.length > 8 ? (
        <Input value={search} onChangeText={setSearch} placeholder={t("udhaar.search_ph")} testID="customer-search" />
      ) : null}
      <Chips
        options={options}
        value={value ?? (required ? null : "none")}
        onChange={(v) => onChange(v === "none" ? null : v)}
        wrap
        testIDPrefix="customer-chip"
      />
      {adding ? (
        <View style={styles.addBox}>
          <Input label={t("udhaar.name")} value={name} onChangeText={setName} testID="quick-customer-name" />
          <Input label={`${t("udhaar.phone")} (${t("common.optional")})`} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="quick-customer-phone" />
          <View style={styles.addActions}>
            <Button label={t("common.cancel")} variant="secondary" small onPress={() => setAdding(false)} style={{ flex: 1 }} />
            <Button
              label={t("udhaar.save_customer")}
              small
              loading={create.isPending}
              disabled={!name.trim()}
              onPress={() => create.mutate()}
              style={{ flex: 1 }}
              testID="quick-customer-save"
            />
          </View>
        </View>
      ) : (
        <Button label={t("udhaar.new_customer")} variant="ghost" small icon="person-add-outline" onPress={() => setAdding(true)} testID="quick-customer-add" />
      )}
      {required && !value ? <AppText style={styles.hint}>{t("udhaar.required_for_credit")}</AppText> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: spacing.md },
  addBox: { gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: radius.md, padding: spacing.lg },
  addActions: { flexDirection: "row", gap: spacing.md },
  hint: { fontSize: 13, color: colors.warning, fontWeight: "700" },
}));
