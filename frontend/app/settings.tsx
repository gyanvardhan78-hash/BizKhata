import { Platform, Pressable, ScrollView, Share, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { Chips } from "@/src/components/ui/chips";
import { useConfirm } from "@/src/components/ui/confirm";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/contexts/auth";
import { useProfile, profileKey } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { BUILD_LABEL } from "@/src/buildInfo";
import { makeStyles, radius, shadow1, spacing, useTheme } from "@/src/theme";

export default function Settings() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const { signOut } = useAuth();
  const { data: profile } = useProfile();
  const isOwner = profile?.is_owner;
  const settings = profile?.business?.settings ?? { batch_enabled: false, expiry_enabled: false };
  const canEdit = profile?.can_edit !== false;

  const setLangMut = useMutation({
    mutationFn: (l: "en" | "hi") => api("/profile/language", { method: "PUT", body: { language: l } }),
  });
  const changeLang = (l: "en" | "hi") => {
    setLang(l);
    setLangMut.mutate(l);
    toast.show(t("toast.language_changed"));
  };

  const settingsMut = useMutation({
    mutationFn: (body: { batch_enabled: boolean; expiry_enabled: boolean }) =>
      api("/profile/settings", { method: "PUT", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: profileKey }),
  });

  const demo = useMutation({
    mutationFn: (action: "load" | "clear") => api(`/demo/${action}`, { method: "POST" }),
    onSuccess: (_d, action) => {
      qc.invalidateQueries();
      toast.show(action === "load" ? t("toast.demo_loaded") : t("toast.demo_cleared"));
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const download = async (kind: "sales" | "expenses" | "inventory") => {
    try {
      const csv = await api<string>(`/export?kind=${kind}`, { raw: true });
      if (Platform.OS === "web" && typeof document !== "undefined") {
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `bizkhata_${kind}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: `bizkhata_${kind}.csv`, message: csv });
      }
      toast.show(t("toast.downloaded"));
    } catch {
      toast.show(t("toast.download_failed"), "error");
    }
  };

  const onLogout = async () => {
    const ok = await confirm({ title: t("common.logout"), confirmLabel: t("common.logout"), cancelLabel: t("common.cancel"), danger: true });
    if (ok) await signOut();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("settings.title")} showBack />
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xl }]} showsVerticalScrollIndicator={false}>
        {/* Language */}
        <Section title={t("settings.language")}>
          <Chips
            options={[{ value: "en", label: "English" }, { value: "hi", label: "हिंदी" }]}
            value={lang}
            onChange={(v) => changeLang(v as "en" | "hi")}
            wrap
            testIDPrefix="settings-lang"
          />
        </Section>

        {!isOwner ? (
          <>
            {/* Inventory options */}
            <Section title={t("settings.inventory_options")}>
              <Row
                label={t("settings.batch_number")}
                right={
                  <Switch
                    value={settings.batch_enabled}
                    onValueChange={(v) => canEdit && settingsMut.mutate({ batch_enabled: v, expiry_enabled: settings.expiry_enabled })}
                    testID="settings-batch-switch"
                  />
                }
              />
              <Row
                label={t("settings.expiry_date")}
                right={
                  <Switch
                    value={settings.expiry_enabled}
                    onValueChange={(v) => canEdit && settingsMut.mutate({ batch_enabled: settings.batch_enabled, expiry_enabled: v })}
                    testID="settings-expiry-switch"
                  />
                }
              />
            </Section>

            {/* Data */}
            <Section title={t("settings.data")}>
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.sales")}`} onPress={() => download("sales")} testID="download-sales" />
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.expenses")}`} onPress={() => download("expenses")} testID="download-expenses" />
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.stock")}`} onPress={() => download("inventory")} testID="download-inventory" />
            </Section>

            {/* Sample data */}
            {canEdit ? (
              <Section title={t("settings.sample_data")}>
                <ActionRow icon="sparkles-outline" label={t("settings.load_sample")} onPress={() => demo.mutate("load")} testID="load-demo" />
                <ActionRow icon="trash-outline" label={t("settings.clear_sample")} onPress={() => demo.mutate("clear")} testID="clear-demo" danger />
              </Section>
            ) : null}

            {/* Account info */}
            <Section title={t("settings.account")}>
              <Row label={t("settings.business")} right={<AppText style={styles.value}>{profile?.business?.name}</AppText>} />
              <Row label={t("settings.plan")} right={<AppText style={styles.value}>{profile?.plan?.toUpperCase()}</AppText>} />
            </Section>
          </>
        ) : null}

        {/* Legal */}
        <Section title={t("settings.legal")}>
          <ActionRow icon="shield-checkmark-outline" label={t("settings.privacy_policy")} onPress={() => router.push("/legal?tab=privacy")} testID="settings-privacy" />
          <ActionRow icon="document-text-outline" label={t("settings.terms")} onPress={() => router.push("/legal?tab=terms")} testID="settings-terms" />
        </Section>

        <Pressable style={styles.logout} onPress={onLogout} testID="logout-button">
          <Icon name="log-out-outline" size={22} color={colors.error} />
          <AppText style={styles.logoutText}>{t("common.logout")}</AppText>
        </Pressable>
      <AppText style={{ textAlign: "center", fontSize: 12, color: colors.muted, marginTop: spacing.lg }}>{BUILD_LABEL}</AppText>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <AppText style={styles.sectionTitle}>{title}</AppText>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Row({ label, right }: { label: string; right?: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <AppText style={styles.rowLabel}>{label}</AppText>
      {right}
    </View>
  );
}

function ActionRow({ icon, label, onPress, testID, danger }: { icon: any; label: string; onPress: () => void; testID: string; danger?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable style={styles.row} onPress={onPress} testID={testID}>
      <Icon name={icon} size={20} color={danger ? colors.error : colors.brandPrimary} />
      <AppText style={[styles.rowLabel, { flex: 1 }, danger && { color: colors.error }]}>{label}</AppText>
      <Icon name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.xl },
  section: { gap: spacing.sm },
  sectionTitle: { fontSize: 14, fontWeight: "800", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5, marginLeft: spacing.xs },
  card: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, overflow: "hidden", ...shadow1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  rowLabel: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  value: { fontSize: 15, fontWeight: "700", color: colors.muted },
  logout: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.error,
  },
  logoutText: { fontSize: 16, fontWeight: "800", color: colors.error },
}));
