import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Chips } from "@/src/components/ui/chips";
import { LanguageToggle } from "@/src/components/ui/header";
import { api } from "@/src/api/client";
import { profileKey } from "@/src/hooks/useProfile";
import { useI18n } from "@/src/i18n";
import { useToast } from "@/src/components/ui/toast";
import { BUSINESS_TYPES } from "@/src/constants";
import { makeStyles, spacing } from "@/src/theme";

export default function Onboarding() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t, lang } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();

  const [name, setName] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: () => api("/onboarding", { method: "POST", body: { name: name.trim(), type, language: lang } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: profileKey });
    },
    onError: () => toast.show(t("toast.error"), "error"),
  });

  const submit = () => {
    if (!name.trim()) {
      setError(t("common.required"));
      return;
    }
    if (!type) return;
    setError("");
    mutation.mutate();
  };

  const typeOptions = BUSINESS_TYPES.map((v) => ({ value: v, label: t(`business_types.${v}`) }));

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + 100 }]}
        bottomOffset={90}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <AppText style={styles.title}>{t("onboarding.title")}</AppText>
            <AppText style={styles.subtitle}>{t("onboarding.subtitle")}</AppText>
          </View>
          <LanguageToggle />
        </View>

        <Input
          label={t("onboarding.business_name")}
          placeholder={t("onboarding.business_name_ph")}
          value={name}
          onChangeText={setName}
          error={error}
          testID="onboarding-name-input"
        />

        <View style={styles.section}>
          <AppText style={styles.label}>{t("onboarding.business_type")}</AppText>
          <Chips options={typeOptions} value={type} onChange={setType} wrap testIDPrefix="onboarding-type" />
        </View>

        <View style={styles.noteBox}>
          <AppText style={styles.noteText}>{t("onboarding.trial_note")}</AppText>
        </View>
      </KeyboardAwareScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          label={t("onboarding.start")}
          onPress={submit}
          loading={mutation.isPending}
          disabled={!name.trim() || !type}
          testID="onboarding-submit"
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.xl, gap: spacing.xl },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  title: { fontSize: 30, fontWeight: "800", color: colors.onSurface },
  subtitle: { fontSize: 16, color: colors.muted, marginTop: spacing.xs },
  section: { gap: spacing.md },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  noteBox: { backgroundColor: colors.brandTertiary, borderRadius: 12, padding: spacing.lg },
  noteText: { color: colors.onBrandTertiary, fontSize: 14, lineHeight: 20 },
  footer: {
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
