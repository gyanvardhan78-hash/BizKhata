import { useMemo, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { ConfirmBar } from "@/src/components/ui/confirm-bar";
import { ScreenHeader } from "@/src/components/ui/header";
import { useToast } from "@/src/components/ui/toast";
import { CustomersResp } from "@/src/components/customer-picker";
import { api } from "@/src/api/client";
import { useI18n } from "@/src/i18n";
import { useProfile } from "@/src/hooks/useProfile";
import { makeStyles, spacing } from "@/src/theme";

export default function CustomerForm() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;

  const { data } = useQuery({ queryKey: ["customers"], queryFn: () => api<CustomersResp>("/customers"), enabled: isEdit });
  const existing = data?.items.find((c) => c.id === id);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [remindOn, setRemindOn] = useState("");
  const [gstin, setGstin] = useState("");
  const { data: gstProfile } = useProfile();
  const gstEnabled = !!(gstProfile?.business as any)?.gst?.enabled;
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  useMemo(() => {
    if (existing && !loaded) {
      setName(existing.name);
      setPhone(existing.phone ?? "");
      setNote(existing.note ?? "");
      setRemindOn((existing as any).remind_on ?? "");
      setGstin((existing as any).gstin ?? "");
      setLoaded(true);
    }
  }, [existing, loaded]);

  const onApiError = (e: any) => {
    const d = String(e?.detail ?? "");
    if (d.includes("customer_exists")) toast.show(t("udhaar.exists"), "error");
    else if (d.includes("customer_has_balance")) toast.show(t("udhaar.has_balance"), "error");
    else if (d.includes("trial_ended")) toast.show(t("toast.trial_ended_edit"), "error");
    else if (d.includes("Reminder date")) toast.show(t("alerts.remind_help"), "error");
    else if (d.includes("GSTIN")) toast.show(t("gst.customer_gstin_err"), "error");
    else toast.show(`${t("toast.error")}${d ? " (" + d + ")" : ""}`, "error");
  };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["customers"] });
    qc.invalidateQueries({ queryKey: ["ledger"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["sales"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), phone: phone.trim() || null, note: note.trim() || null, remind_on: remindOn.trim() || null, gstin: gstin.trim().toUpperCase() || null };
      return isEdit ? api(`/customers/${id}`, { method: "PUT", body }) : api("/customers", { method: "POST", body });
    },
    onSuccess: () => {
      refresh();
      toast.show(t("toast.saved"));
      router.back();
    },
    onError: onApiError,
  });

  const del = useMutation({
    mutationFn: () => api(`/customers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      refresh();
      toast.show(t("toast.deleted"));
      router.back(); // the ledger screen closes itself when the customer no longer exists
    },
    onError: (e: any) => {
      setConfirmDel(false);
      onApiError(e);
    },
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("common.required"));
      return;
    }
    setError("");
    save.mutate();
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={isEdit ? t("udhaar.edit_customer") : t("udhaar.add_customer")} showBack />
      <KeyboardAwareScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]} bottomOffset={90} showsVerticalScrollIndicator={false}>
        <Input label={t("udhaar.name")} value={name} onChangeText={setName} error={error} testID="customer-name" />
        <Input label={`${t("udhaar.phone")} (${t("common.optional")})`} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="customer-phone" />
        <Input label={`${t("udhaar.note")} (${t("common.optional")})`} value={note} onChangeText={setNote} testID="customer-note" />
        {gstEnabled ? <Input label={t("gst.customer_gstin")} value={gstin} onChangeText={(v) => setGstin(v.toUpperCase())} autoCapitalize="characters" maxLength={15} testID="customer-gstin" /> : null}
        <View style={{ gap: spacing.sm }}>
          <Input label={`${t("alerts.remind_on")} (${t("common.optional")})`} value={remindOn} onChangeText={setRemindOn} placeholder="YYYY-MM-DD" testID="customer-remind" />
          <AppText style={{ fontSize: 12, opacity: 0.7 }}>{t("alerts.remind_help")}</AppText>
        </View>
        {isEdit ? (
          confirmDel ? (
            <View style={styles.confirmBox}>
              <ConfirmBar
                text={t("udhaar.delete_confirm")}
                confirmLabel={t("common.delete")}
                cancelLabel={t("common.cancel")}
                onCancel={() => setConfirmDel(false)}
                onConfirm={() => del.mutate()}
                testID="customer-delete-confirm"
              />
            </View>
          ) : (
            <Button label={t("common.delete")} variant="danger" icon="trash-outline" onPress={() => setConfirmDel(true)} testID="customer-delete" />
          )
        ) : null}
        <AppText style={{ height: 1 }}>{" "}</AppText>
      </KeyboardAwareScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button label={t("udhaar.save_customer")} onPress={submit} loading={save.isPending} testID="customer-submit" />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.lg },
  confirmBox: { backgroundColor: colors.surfaceSecondary, padding: spacing.lg, borderRadius: 12 },
  footer: { padding: spacing.lg, borderTopWidth: 1, borderTopColor: colors.divider, backgroundColor: colors.surface },
}));
