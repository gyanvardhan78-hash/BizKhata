import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { ScreenHeader } from "@/src/components/ui/header";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api/client";
import { fbSendPasswordReset, firebaseErrorKey } from "@/src/firebase/auth";
import { useI18n } from "@/src/i18n";
import { makeStyles, spacing } from "@/src/theme";

export default function ForgotPassword() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const router = useRouter();
  const { data: cfg } = useQuery({ queryKey: ["auth-config"], queryFn: () => api<{ firebase: boolean }>("/auth/config"), retry: 1 });
  const useFb = !!cfg?.firebase;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);

  const say = (text: string, err = false) => { setMsg(text); setIsError(err); };

  const sendCode = async () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return say(t("auth.err_email"), true);
    setBusy(true);
    try {
      if (useFb) {
        // Firebase e-mails the reset link itself
        await fbSendPasswordReset(email);
        setStep(3);
        say(t("auth.reset_link_sent"));
        return;
      }
      await api("/auth/forgot", { method: "POST", body: { email: email.trim() } });
      setStep(2);
      say(t("auth.code_sent"));
    } catch (e: any) {
      if (useFb && !e?.detail) {
        // "user not found" is shown as success so nobody can test which emails have accounts
        if (String(e?.code).includes("user-not-found")) { setStep(3); say(t("auth.reset_link_sent")); return; }
        return say(t(firebaseErrorKey(e)), true);
      }
      say(String(e?.detail).includes("email_not_configured") ? t("auth.err_email_off") : t("toast.error"), true);
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (pw.length < 8) return say(t("auth.err_pw"), true);
    setBusy(true);
    try {
      await api("/auth/reset", { method: "POST", body: { email: email.trim(), code: code.trim(), new_password: pw } });
      setStep(3);
      say(t("auth.reset_done"));
    } catch (e: any) {
      say(String(e?.detail).includes("invalid_code") ? t("auth.err_code") : t("toast.error"), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t("auth.forgot_title")} showBack />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        {step === 1 ? <AppText style={styles.muted}>{useFb ? t("auth.reset_link_sent").split(".")[0] + "." : t("auth.forgot_intro")}</AppText> : null}
        <Input label={t("auth.email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" editable={step === 1} testID="forgot-email" />
        {step === 2 ? (
          <>
            <Input label={t("auth.code")} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} testID="forgot-code" />
            <Input label={t("auth.new_password")} value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" testID="forgot-new-password" />
          </>
        ) : null}
        {msg ? <AppText style={[styles.msg, { color: isError ? "#DC2626" : "#16A34A" }]} testID="forgot-message">{msg}</AppText> : null}
        {step === 1 ? <Button label={useFb ? t("auth.send_link") : t("auth.send_code")} onPress={sendCode} loading={busy} testID="forgot-send" /> : null}
        {step === 2 ? <Button label={t("auth.reset_btn")} onPress={reset} loading={busy} disabled={code.length < 6} testID="forgot-reset" /> : null}
        {step === 3 ? <Button label={t("auth.back_login")} onPress={() => router.replace("/login")} testID="forgot-back" /> : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  body: { padding: spacing.xl, gap: spacing.lg },
  muted: { color: colors.muted, fontSize: 14 },
  msg: { fontSize: 14, fontWeight: "700" },
}));
