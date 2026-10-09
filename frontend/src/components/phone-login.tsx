import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { api } from "@/src/api/client";
import { PhoneConfirmation, fbOnUser, fbPhoneStart, firebaseAvailable, firebaseErrorDetail, firebaseErrorKey } from "@/src/firebase/auth";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { makeStyles, spacing } from "@/src/theme";

const clean = (v: string) => v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "").slice(0, 10);

// Phone number + OTP sign-in (a new number automatically creates an account).
export function PhoneLogin() {
  const styles = useStyles();
  const { t } = useI18n();
  const { signInWithPhone, signInWithFirebaseToken } = useAuth();
  const useFb = firebaseAvailable; // on a phone the number is always verified by Firebase
  const confirmation = useRef<PhoneConfirmation | null>(null);
  const exchanging = useRef(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const explain = (e: any) => {
    if (useFb && !e?.detail) return t(firebaseErrorKey(e));
    const d = String(e?.detail ?? "");
    if (/firebase_(wrong_project|token_invalid|token_expired)/.test(d)) return t("auth.err_server_firebase");
    if (d.includes("firebase_certs_unreachable")) return t("auth.err_server_down");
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
    setDetail("");
    setBusy(true);
    try {
      if (useFb) {
        confirmation.current = await fbPhoneStart(`+91${phone}`);
        setStep(2);
        setCode("");
        setWait(30);
      } else {
        const res = await api<{ resend_in: number }>("/auth/phone/send", { method: "POST", body: { phone } });
        setStep(2);
        setCode("");
        setWait(res.resend_in ?? 30);
      }
    } catch (e: any) {
      setError(explain(e));
      setDetail(firebaseErrorDetail(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError("");
    setBusy(true);
    try {
      if (useFb) {
        if (!confirmation.current) throw Object.assign(new Error("no confirmation"), { code: "auth/session-expired" });
        if (exchanging.current) return;
        exchanging.current = true;
        await signInWithFirebaseToken(await confirmation.current.confirm(code.trim()));
      } else await signInWithPhone(phone, code);
    } catch (e: any) {
      exchanging.current = false;
      setError(explain(e));
      setDetail(firebaseErrorDetail(e));
    } finally {
      setBusy(false);
    }
  };

  // Many Android phones read the SMS themselves and Firebase signs the user in without typing the code.
  useEffect(() => {
    if (!useFb || step !== 2) return;
    return fbOnUser(async (getToken) => {
      if (exchanging.current) return;
      exchanging.current = true;
      try {
        await signInWithFirebaseToken(await getToken());
      } catch (e: any) {
        exchanging.current = false;
        setError(explain(e));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useFb, step]);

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
      {error && detail ? <AppText style={styles.detail} selectable testID="phone-detail">{t("auth.details")}: {detail}</AppText> : null}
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
  detail: { color: colors.muted, fontSize: 12 },
  links: { flexDirection: "row", justifyContent: "space-between" },
  link: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
}));
