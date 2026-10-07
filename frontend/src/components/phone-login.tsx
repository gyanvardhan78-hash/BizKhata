import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { makeStyles, spacing } from "@/src/theme";

const clean = (v: string) => v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "").slice(0, 10);

// Phone number + OTP sign-in (a new number automatically creates an account).
export function PhoneLogin() {
  const styles = useStyles();
  const { t } = useI18n();
  const { signInWithPhone } = useAuth();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const explain = (e: any) => {
    const d = String(e?.detail ?? "");
    if (d.includes("invalid_phone")) return t("phone.err_invalid");
    if (d.includes("wait_before_resend")) return t("phone.err_wait");
    if (d.includes("too_many_otps")) return t("phone.err_many");
    if (d.includes("sms_failed")) return t("phone.err_sms");
    if (d.includes("invalid_code")) return t("phone.err_code");
    return t("toast.error");
  };

  const send = async () => {
    if (phone.length !== 10) return setError(t("phone.err_invalid"));
    setError("");
    setBusy(true);
    try {
      const res = await api<{ resend_in: number }>("/auth/phone/send", { method: "POST", body: { phone } });
      setStep(2);
      setCode("");
      setWait(res.resend_in ?? 30);
    } catch (e: any) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError("");
    setBusy(true);
    try {
      await signInWithPhone(phone, code);
    } catch (e: any) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={styles.row}>
        <View style={styles.prefix}><AppText style={styles.prefixText}>{t("phone.prefix")}</AppText></View>
        <View style={{ flex: 1 }}>
          <Input label={t("phone.number")} value={phone} onChangeText={(v) => setPhone(clean(v))} keyboardType="phone-pad" maxLength={14} editable={step === 1} testID="phone-number" />
        </View>
      </View>
      {step === 2 ? (
        <>
          <AppText style={styles.muted}>{t("phone.sent_to", { phone })}</AppText>
          <Input label={t("phone.otp")} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} testID="phone-otp" />
        </>
      ) : null}
      {error ? <AppText style={styles.error} testID="phone-error">{error}</AppText> : null}
      {step === 1 ? (
        <Button label={t("phone.send")} onPress={send} loading={busy} disabled={phone.length !== 10} testID="phone-send" />
      ) : (
        <>
          <Button label={t("phone.verify")} onPress={verify} loading={busy} disabled={code.length !== 6} testID="phone-verify" />
          <View style={styles.links}>
            <Pressable onPress={send} disabled={wait > 0 || busy} testID="phone-resend">
              <AppText style={[styles.link, wait > 0 && { opacity: 0.5 }]}>{wait > 0 ? t("phone.resend_in", { n: wait }) : t("phone.resend")}</AppText>
            </Pressable>
            <Pressable onPress={() => { setStep(1); setCode(""); setError(""); }} testID="phone-change">
              <AppText style={styles.link}>{t("phone.change")}</AppText>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
  prefix: { height: 56, paddingHorizontal: spacing.lg, borderRadius: 12, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  prefixText: { fontWeight: "800", color: colors.onSurface, fontSize: 16 },
  muted: { color: colors.muted, fontSize: 14 },
  error: { color: colors.error, fontWeight: "700", fontSize: 14 },
  links: { flexDirection: "row", justifyContent: "space-between" },
  link: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
}));
