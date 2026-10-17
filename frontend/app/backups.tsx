import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { Button } from "@/src/components/ui/button";
import { ConfirmBar } from "@/src/components/ui/confirm-bar";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useGate } from "@/src/hooks/useGate";
import { useI18n } from "@/src/i18n";
import { shareBase64File } from "@/src/utils/fileShare";
import { formatDate } from "@/src/utils/format";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

type Backup = { id: string; kind: string; created_at: string; size: number; counts: Record<string, number> };

export default function Backups() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { has } = useGate();
  const [confirm, setConfirm] = useState<{ id: string; what: "restore" | "delete" } | null>(null);
  const { data } = useQuery({ queryKey: ["backups"], queryFn: () => api<{ items: Backup[] }>("/backups"), enabled: has("backup") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["backups"] });

  const make = useMutation({ mutationFn: () => api("/backups", { method: "POST" }), onSuccess: () => { refresh(); toast.show(t("backup.saved")); }, onError: () => toast.show(t("toast.error"), "error") });
  const restore = useMutation({
    mutationFn: (id: string) => api(`/backups/${id}/restore`, { method: "POST", body: { confirm: true } }),
    onSuccess: () => { qc.invalidateQueries(); toast.show(t("backup.restored")); },
    onError: () => toast.show(t("toast.error"), "error"),
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/backups/${id}`, { method: "DELETE" }), onSuccess: () => { refresh(); toast.show(t("backup.deleted")); } });
  const download = async (id: string) => {
    try {
      const r = await api<{ filename: string; content_base64: string }>(`/backups/${id}/download`);
      await shareBase64File(r.filename, r.content_base64, "application/json");
    } catch { toast.show(t("mr.export_failed"), "error"); }
  };
  const kind = (k: string) => t(`backup.kind_${k}`);
  const time = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

  if (!has("backup")) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t("backup.title")} showBack />
        <View style={styles.center}>
          <Icon name="lock-closed" size={40} color={colors.warning} />
          <AppText style={styles.lead}>{t("backup.pro_only")}</AppText>
          <Button label={t("plans.view_plans")} onPress={() => router.push("/plans?need=backup")} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <ScreenHeader title={t("backup.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}>
        <AppText style={styles.muted}>{t("backup.auto_note")}</AppText>
        <Button label={t("backup.now")} icon="cloud-upload-outline" onPress={() => make.mutate()} loading={make.isPending} testID="backup-now" />
        {data && data.items.length === 0 ? <AppText style={styles.muted}>{t("backup.empty")}</AppText> : null}
        {data?.items.map((b) => (
          <View key={b.id} style={styles.card} testID={`backup-row-${b.id}`}>
            {confirm?.id === b.id ? (
              <ConfirmBar
                text={confirm.what === "restore" ? t("backup.restore_confirm") : t("backup.delete_confirm")}
                confirmLabel={confirm.what === "restore" ? t("backup.restore") : t("common.delete")}
                cancelLabel={t("common.cancel")}
                onCancel={() => setConfirm(null)}
                onConfirm={() => { const c = confirm; setConfirm(null); if (c.what === "restore") restore.mutate(b.id); else del.mutate(b.id); }}
                testID="backup-confirm"
              />
            ) : (
              <>
                <AppText style={styles.title}>{kind(b.kind)}</AppText>
                <AppText style={styles.muted}>{formatDate(b.created_at.slice(0, 10))} · {time(b.created_at)} · {t("backup.size", { kb: Math.max(1, Math.round(b.size / 1024)) })}</AppText>
                <AppText style={styles.muted}>{t("backup.counts", { p: b.counts.products ?? 0, s: b.counts.sales ?? 0, c: b.counts.customers ?? 0 })}</AppText>
                <View style={styles.actions}>
                  <Button label={t("backup.restore")} small variant="secondary" onPress={() => setConfirm({ id: b.id, what: "restore" })} style={{ flex: 1 }} testID={`backup-restore-${b.id}`} />
                  <Button label={t("backup.download")} small variant="secondary" onPress={() => download(b.id)} style={{ flex: 1 }} />
                  <Button label={t("common.delete")} small variant="ghost" onPress={() => setConfirm({ id: b.id, what: "delete" })} />
                </View>
              </>
            )}
          </View>
        ))}
        <AppText style={styles.muted}>{t("backup.kept_note")}</AppText>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg, padding: spacing.xl },
  lead: { fontSize: 16, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  scroll: { padding: spacing.lg, gap: spacing.md },
  muted: { fontSize: 12, color: colors.muted },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, ...shadow1 },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
}));
