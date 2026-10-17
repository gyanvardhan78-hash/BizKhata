import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Chips } from "@/src/components/ui/chips";
import { ConfirmBar } from "@/src/components/ui/confirm-bar";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useGate } from "@/src/hooks/useGate";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Member = { id: string; email: string; name: string; role: string; status: string };

export default function Staff() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { has } = useGate();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("cashier");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");

  const { data } = useQuery({ queryKey: ["staff"], queryFn: () => api<{ items: Member[]; limit: number; used: number }>("/staff"), enabled: has("multi_user") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["staff"] });
  const explain = (e: any) => {
    const d = String(e?.detail ?? "");
    const k = ["already_has_business", "already_staff", "staff_limit", "that_is_you", "cannot_add_admin"].find((x) => d.includes(x));
    return k ? t(`staff.err_${k}`) : t("toast.error");
  };
  const add = useMutation({
    mutationFn: () => api("/staff", { method: "POST", body: { email: email.trim(), name: name.trim(), role } }),
    onSuccess: () => { refresh(); setEmail(""); setName(""); setError(""); toast.show(t("staff.saved")); },
    onError: (e: any) => setError(explain(e)),
  });
  const change = useMutation({ mutationFn: (v: { id: string; role: string }) => api(`/staff/${v.id}`, { method: "PUT", body: { role: v.role } }), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/staff/${id}`, { method: "DELETE" }),
    onSuccess: () => { refresh(); toast.show(t("staff.removed")); },
  });
  const roleOpts = ["manager", "cashier", "viewer"].map((r) => ({ value: r, label: t(`staff.${r}`) }));

  if (!has("multi_user")) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("staff.title")} showBack />
        <View style={styles.body}>
          <Icon name="lock-closed" size={40} color={colors.warning} />
          <AppText style={styles.lead}>{t("staff.pro_only")}</AppText>
          <Button label={t("plans.view_plans")} onPress={() => router.push("/plans?need=multi_user")} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("staff.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        {data ? <AppText style={styles.muted}>{t("staff.count", { used: data.used, limit: data.limit })}</AppText> : null}
        <View style={styles.card}>
          <AppText style={styles.cardTitle}>{t("staff.add")}</AppText>
          <AppText style={styles.muted}>{t("staff.help")}</AppText>
          <Input label={t("staff.email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" testID="staff-email" />
          <Input label={t("staff.name")} value={name} onChangeText={setName} testID="staff-name" />
          <AppText style={styles.label}>{t("staff.role")}</AppText>
          <Chips options={roleOpts} value={role} onChange={setRole} wrap testIDPrefix="staff-role" />
          <AppText style={styles.muted}>{t(`staff.${role}_help`)}</AppText>
          {error ? <AppText style={styles.error}>{error}</AppText> : null}
          <Button label={t("staff.add")} onPress={() => add.mutate()} loading={add.isPending} disabled={!email.trim() || !name.trim()} testID="staff-add" />
        </View>
        {data && data.items.length === 0 ? <AppText style={styles.muted}>{t("staff.none")}</AppText> : null}
        {data?.items.map((m) => (
          <View key={m.id} style={styles.card} testID={`staff-row-${m.id}`}>
            {pending === m.id ? (
              <ConfirmBar text={t("staff.remove_confirm")} confirmLabel={t("common.delete")} cancelLabel={t("common.cancel")} onCancel={() => setPending(null)} onConfirm={() => { setPending(null); remove.mutate(m.id); }} />
            ) : (
              <>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <AppText style={styles.name}>{m.name}</AppText>
                    <AppText style={styles.muted}>{m.email}</AppText>
                    <AppText style={[styles.badge, { color: m.status === "active" ? colors.success : colors.warning }]}>{m.status === "active" ? t("staff.active") : t("staff.invited")}</AppText>
                  </View>
                  <Pressable onPress={() => setPending(m.id)} style={styles.del} testID={`staff-remove-${m.id}`}><Icon name="trash-outline" size={20} color={colors.error} /></Pressable>
                </View>
                <Chips options={roleOpts} value={m.role} onChange={(r) => change.mutate({ id: m.id, role: r })} wrap testIDPrefix={`staff-change-${m.id}`} />
              </>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  body: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, padding: spacing.xl },
  lead: { fontSize: 16, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  scroll: { padding: spacing.lg, gap: spacing.md },
  muted: { fontSize: 13, color: colors.muted },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  error: { color: colors.error, fontWeight: "700", fontSize: 14 },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md, ...shadow1 },
  cardTitle: { fontSize: 17, fontWeight: "800", color: colors.brandPrimary },
  rowTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  name: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  badge: { fontSize: 12, fontWeight: "800", marginTop: 2 },
  del: { padding: spacing.md },
}));
