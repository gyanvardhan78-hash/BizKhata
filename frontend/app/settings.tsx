import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Share, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Icon } from "@/src/components/ui/icon";
import { ScreenHeader } from "@/src/components/ui/header";
import { Chips } from "@/src/components/ui/chips";
import { Input } from "@/src/components/ui/input";
import { useGate } from "@/src/hooks/useGate";
import { usePerm } from "@/src/hooks/usePerm";
import { clearPin, hasPin } from "@/src/security/pin";
import { REMINDER_HOURS, askNotificationPermission, loadReminderPrefs, refreshReminderFromServer, saveReminderPrefs } from "@/src/utils/reminders";
import { Button } from "@/src/components/ui/button";
import { useConfirm } from "@/src/components/ui/confirm";
import { useToast } from "@/src/components/ui/toast";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/contexts/auth";
import { useProfile, profileKey } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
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
  const settings: { batch_enabled: boolean; expiry_enabled: boolean; block_oversell?: boolean } = profile?.business?.settings ?? { batch_enabled: false, expiry_enabled: false };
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
    mutationFn: (body: { batch_enabled: boolean; expiry_enabled: boolean; block_oversell?: boolean; udhaar_overdue_days?: number }) =>
      api("/profile/settings", { method: "PUT", body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: profileKey });
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
  });

  const [remEnabled, setRemEnabled] = useState(false);
  const [remHour, setRemHour] = useState(9);
  useEffect(() => {
    loadReminderPrefs().then((p) => { setRemEnabled(p.enabled); setRemHour(p.hour); });
  }, []);
  const applyReminder = async (enabled: boolean, hour: number) => {
    if (enabled && !(await askNotificationPermission())) {
      toast.show(t("reminder.denied"), "error");
      setRemEnabled(false);
      await saveReminderPrefs({ enabled: false, hour });
      return;
    }
    setRemEnabled(enabled);
    setRemHour(hour);
    await saveReminderPrefs({ enabled, hour });
    await refreshReminderFromServer(t);
    toast.show(t(enabled ? "reminder.on_saved" : "reminder.off_saved"));
  };
  const { has } = useGate();
  const { canSettings } = usePerm();
  const [pinSet, setPinSet] = useState(false);
  useEffect(() => { hasPin().then(setPinSet); }, []);
  const gstSaved = (profile?.business as any)?.gst ?? {};
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstin, setGstin] = useState("");
  const [gstScheme, setGstScheme] = useState<"regular" | "composition">("regular");
  const [gstIncl, setGstIncl] = useState(true);
  useEffect(() => {
    setGstEnabled(!!gstSaved.enabled);
    setGstin(gstSaved.gstin ?? "");
    setGstScheme(gstSaved.scheme === "composition" ? "composition" : "regular");
    setGstIncl(gstSaved.prices_include_gst !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gstSaved.enabled, gstSaved.gstin, gstSaved.scheme, gstSaved.prices_include_gst]);
  const gstMut = useMutation({
    mutationFn: () => api("/profile/gst", { method: "PUT", body: { enabled: gstEnabled, gstin: gstin.trim().toUpperCase() || null, scheme: gstScheme, prices_include_gst: gstIncl } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: profileKey }); toast.show(t("gst.saved")); },
    onError: (e: any) => toast.show(String(e?.detail).includes("gstin_invalid") ? t("gst.err_gstin") : t("toast.error"), "error"),
  });
  const [billPhone, setBillPhone] = useState("");
  const [billAddress, setBillAddress] = useState("");
  useEffect(() => {
    setBillPhone(profile?.business?.bill_phone ?? "");
    setBillAddress(profile?.business?.bill_address ?? "");
  }, [profile?.business?.bill_phone, profile?.business?.bill_address]);
  const detailsMut = useMutation({
    mutationFn: () => api("/profile/bill-details", { method: "PUT", body: { phone: billPhone.trim() || null, address: billAddress.trim() || null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: profileKey });
      toast.show(t("settings_extra.details_saved"));
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const demo = useMutation({
    mutationFn: (action: "load" | "clear") => api(`/demo/${action}`, { method: "POST" }),
    onSuccess: (_d, action) => {
      qc.invalidateQueries();
      toast.show(action === "load" ? t("toast.demo_loaded") : t("toast.demo_cleared"));
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const download = async (kind: "sales" | "expenses" | "inventory" | "customers") => {
    try {
      const csv = await api<string>(`/export?kind=${kind}`, { raw: true });
      if (Platform.OS === "web" && typeof document !== "undefined") {
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `dhanrakshak_${kind}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: `dhanrakshak_${kind}.csv`, message: csv });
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

        {!isOwner && canSettings ? (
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

            {/* Plan */}
            <Section title={t("plans.title")}>
              <ActionRow icon="card-outline" label={`${t("plans.your_plan")}: ${profile?.features?.label ?? ""}`} onPress={() => router.push("/plans")} testID="settings-plan" />
            </Section>

            {/* Stock rules */}
            <Section title={t("settings_extra.stock_rules")}>
              <Row
                label={t("settings_extra.block_oversell")}
                right={
                  <Switch
                    value={!!settings.block_oversell}
                    onValueChange={(v) => {
                      if (canEdit) settingsMut.mutate({ batch_enabled: settings.batch_enabled, expiry_enabled: settings.expiry_enabled, block_oversell: v });
                    }}
                    testID="settings-block-oversell"
                  />
                }
              />
              <View style={styles.helpRow}>
                <AppText style={styles.helpText}>{t("settings_extra.block_oversell_help")}</AppText>
              </View>
              <View style={styles.formBox}>
                <AppText style={styles.helpText}>{t("alerts.overdue_after")}</AppText>
                <Chips
                  options={[3, 7, 15, 30].map((n) => ({ value: String(n), label: t("alerts.days", { n }) }))}
                  value={String((settings as any).udhaar_overdue_days ?? 7)}
                  onChange={(v) => { if (canEdit) settingsMut.mutate({ batch_enabled: settings.batch_enabled, expiry_enabled: settings.expiry_enabled, udhaar_overdue_days: parseInt(v, 10) } as any); }}
                  wrap
                  testIDPrefix="overdue-days"
                />
              </View>
            </Section>

            {/* Daily reminder */}
            <Section title={t("reminder.title")}>
              <Row label={t("reminder.enable")} right={<Switch value={remEnabled} onValueChange={(v) => applyReminder(v, remHour)} testID="settings-reminder" />} />
              {remEnabled ? (
                <View style={styles.formBox}>
                  <AppText style={styles.helpText}>{t("reminder.time")}</AppText>
                  <Chips
                    options={REMINDER_HOURS.map((h) => ({ value: String(h), label: t(`reminder.t_${h}`) }))}
                    value={String(remHour)}
                    onChange={(v) => applyReminder(true, parseInt(v, 10))}
                    wrap
                    testIDPrefix="reminder-hour"
                  />
                </View>
              ) : null}
              <View style={styles.helpRow}><AppText style={styles.helpText}>{t("reminder.help")}</AppText></View>
            </Section>

            {/* GST */}
            <Section title={t("gst.title")}>
              <ActionRow icon="information-circle-outline" label={t("gstscope.link")} onPress={() => router.push("/gst-scope")} testID="settings-gst-scope" />
              {!has("gst") ? (
                <ActionRow icon="lock-closed-outline" label={t("gst.pro_only")} onPress={() => router.push("/plans?need=gst")} testID="settings-gst-locked" />
              ) : (
                <View style={styles.formBox}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <AppText style={{ flex: 1, fontWeight: "700" }}>{t("gst.enable")}</AppText>
                    <Switch value={gstEnabled} onValueChange={setGstEnabled} testID="settings-gst-enable" />
                  </View>
                  {gstEnabled ? (
                    <>
                      <Input label={t("gst.gstin")} value={gstin} onChangeText={(v) => setGstin(v.toUpperCase())} autoCapitalize="characters" maxLength={15} testID="settings-gstin" />
                      <AppText style={styles.helpText}>{t("gst.gstin_help")}</AppText>
                      <AppText style={styles.helpText}>{t("gst.scheme")}</AppText>
                      <Chips options={[{ value: "regular", label: t("gst.regular") }, { value: "composition", label: t("gst.composition") }]} value={gstScheme} onChange={(v) => setGstScheme(v as any)} wrap testIDPrefix="gst-scheme" />
                      {gstScheme === "regular" ? (
                        <>
                          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                            <AppText style={{ flex: 1, fontWeight: "700" }}>{t("gst.prices")}</AppText>
                            <Switch value={gstIncl} onValueChange={setGstIncl} testID="settings-gst-incl" />
                          </View>
                          <AppText style={styles.helpText}>{t("gst.prices_help")}</AppText>
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {canEdit ? <Button label={t("gst.save")} onPress={() => gstMut.mutate()} loading={gstMut.isPending} testID="settings-gst-save" /> : null}
                </View>
              )}
            </Section>

            {/* Bill details */}
            <Section title={t("settings_extra.bill_details")}>
              <View style={styles.formBox}>
                <Input label={t("settings_extra.bill_phone")} value={billPhone} onChangeText={setBillPhone} keyboardType="phone-pad" testID="bill-phone" />
                <Input label={t("settings_extra.bill_address")} value={billAddress} onChangeText={setBillAddress} testID="bill-address" />
                {canEdit ? <Button label={t("settings_extra.save_details")} onPress={() => detailsMut.mutate()} loading={detailsMut.isPending} testID="bill-details-save" /> : null}
              </View>
            </Section>

            {/* Team and safety */}
            <Section title={t("settings_team.title")}>
              <ActionRow icon={has("multi_user") ? "people-outline" : "lock-closed-outline"} label={t("staff.title")} onPress={() => router.push("/staff")} testID="settings-staff" />
              <ActionRow icon={has("activity_log") ? "list-outline" : "lock-closed-outline"} label={t("activity.title")} onPress={() => router.push("/activity-log")} testID="settings-activity" />
              <ActionRow icon={has("backup") ? "cloud-upload-outline" : "lock-closed-outline"} label={t("backup.title")} onPress={() => router.push("/backups")} testID="settings-backups" />
            </Section>

            {/* Data */}
            <Section title={t("settings.data")}>
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.sales")}`} onPress={() => download("sales")} testID="download-sales" />
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.expenses")}`} onPress={() => download("expenses")} testID="download-expenses" />
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("nav.stock")}`} onPress={() => download("inventory")} testID="download-inventory" />
              <ActionRow icon="download-outline" label={`${t("settings.download_data")} · ${t("settings_extra.customers_csv")}`} onPress={() => download("customers")} testID="download-customers" />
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
            {/* App lock (everyone) */}
            <Section title={t("lock.title")}>
              <ActionRow icon="keypad-outline" label={pinSet ? t("lock.change") : t("lock.set")} onPress={() => router.push("/pin-setup")} testID="settings-pin" />
              {pinSet ? <ActionRow icon="close-circle-outline" label={t("lock.remove")} onPress={async () => { await clearPin(); setPinSet(false); toast.show(t("lock.removed")); }} testID="settings-pin-remove" /> : null}
              <View style={styles.helpRow}><AppText style={styles.helpText}>{t("lock.help")}</AppText></View>
            </Section>


        {/* Legal */}
        <Section title={t("settings.legal")}>
          <ActionRow icon="shield-checkmark-outline" label={t("settings.privacy_policy")} onPress={() => router.push("/legal?tab=privacy")} testID="settings-privacy" />
          <ActionRow icon="document-text-outline" label={t("settings.terms")} onPress={() => router.push("/legal?tab=terms")} testID="settings-terms" />
          <ActionRow icon="information-circle-outline" label={t("about.title")} onPress={() => router.push("/about")} testID="settings-about" />
        </Section>

        <Pressable style={styles.logout} onPress={onLogout} testID="logout-button">
          <Icon name="log-out-outline" size={22} color={colors.error} />
          <AppText style={styles.logoutText}>{t("common.logout")}</AppText>
        </Pressable>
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
  helpRow: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  helpText: { fontSize: 13, color: colors.muted },
  formBox: { padding: spacing.lg, gap: spacing.md },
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
