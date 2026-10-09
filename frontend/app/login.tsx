import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pressable, ScrollView, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/src/components/ui/text";
import { Button } from "@/src/components/ui/button";
import { Icon } from "@/src/components/ui/icon";
import { Input } from "@/src/components/ui/input";
import { api } from "@/src/api/client";
import { PhoneLogin } from "@/src/components/phone-login";
import { fbEmailRegister, fbEmailSignIn, fbGoogle, firebaseAvailable, firebaseErrorDetail, firebaseErrorKey } from "@/src/firebase/auth";
import { useAuth } from "@/src/contexts/auth";
import { useI18n } from "@/src/i18n";
import { makeStyles, radius, shadow1, spacing } from "@/src/theme";

const HERO = "https://images.unsplash.com/photo-1658314756218-72907d818aa7?crop=entropy&cs=srgb&fm=jpg&q=85&w=1080";

export default function Login() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t, lang, setLang } = useI18n();
  const { signInWithEmail, registerWithEmail, signInWithGoogle, signInWithFirebaseToken } = useAuth();
  const router = useRouter();
  const { data: cfg } = useQuery({ queryKey: ["auth-config"], queryFn: () => api<{ google: boolean; email_reset: boolean; phone: boolean; firebase: boolean }>("/auth/config"), retry: 1 });
  const useFb = firebaseAvailable; // on a phone, Google / email / phone ALWAYS go through Firebase
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [method, setMethod] = useState<"email" | "phone">("email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState("");

  const explain = (e: any): string => {
    if (useFb && !e?.detail) {
      const k = firebaseErrorKey(e);
      return k === "cancelled" ? "" : t(k);
    }
    const d = String(e?.detail ?? e?.message ?? "");
    if (d.includes("owner_must_verify")) return t("auth.err_owner_verify");
    if (/firebase_(wrong_project|token_invalid|token_expired)/.test(d)) return t("auth.err_server_firebase");
    if (d.includes("firebase_certs_unreachable")) return t("auth.err_server_down");
    if (d.includes("invalid_credentials")) return t("auth.err_invalid");
    if (d.includes("email_exists")) return t("auth.err_exists");
    if (d.includes("too_many_attempts")) return t("auth.err_locked");
    if (d.includes("owner_must_use_google")) return t("auth.err_owner");
    if (e?.status === 422) return t("auth.err_fields");
    return t("toast.error");
  };

  const onEmail = async () => {
    const em = email.trim();
    if (mode === "signup" && !name.trim()) return setError(t("auth.err_name"));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return setError(t("auth.err_email"));
    if (password.length < 8) return setError(t("auth.err_pw"));
    setError("");
    setDetail("");
    setBusy("email");
    try {
      if (useFb) {
        const token = mode === "signup" ? await fbEmailRegister(em, password) : await fbEmailSignIn(em, password);
        await signInWithFirebaseToken(token, mode === "signup" ? name : undefined);
      } else if (mode === "signup") await registerWithEmail(name, em, password);
      else await signInWithEmail(em, password);
    } catch (e: any) {
      setError(explain(e));
      setDetail(firebaseErrorDetail(e));
    } finally {
      setBusy(null);
    }
  };

  const onGoogle = async () => {
    setError("");
    setDetail("");
    setBusy("google");
    try {
      if (useFb) await signInWithFirebaseToken(await fbGoogle());
      else await signInWithGoogle();
    } catch (e: any) {
      const msg = String(e?.message).includes("cancel") ? "" : explain(e);
      if (msg) {
        setError(msg);
        setDetail(firebaseErrorDetail(e));
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.hero}>
        <Image source={{ uri: HERO }} style={styles.heroImg} contentFit="cover" />
        <LinearGradient colors={["rgba(15,23,42,0.1)", "rgba(15,23,42,0.85)"]} style={styles.scrim} />
        <View style={[styles.langToggle, { top: insets.top + spacing.md }]}>
          <Pressable
            testID="login-lang-toggle"
            onPress={() => setLang(lang === "en" ? "hi" : "en")}
            style={styles.langPill}
          >
            <Icon name="language" size={16} color="#FFFFFF" />
            <AppText style={styles.langText}>{lang === "en" ? "हिंदी" : "English"}</AppText>
          </Pressable>
        </View>
        <View style={styles.heroText}>
          <AppText style={styles.brand}>{t("common.appName")}</AppText>
          <AppText style={styles.tagline}>{t("login.tagline")}</AppText>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        {method === "phone" ? (
          <PhoneLogin />
        ) : (
          <>
        <View style={styles.tabs}>
          <Pressable style={[styles.tab, mode === "login" && styles.tabOn]} onPress={() => { setMode("login"); setError(""); }} testID="login-tab-login">
            <AppText style={[styles.tabText, mode === "login" && styles.tabTextOn]}>{t("auth.title_login")}</AppText>
          </Pressable>
          <Pressable style={[styles.tab, mode === "signup" && styles.tabOn]} onPress={() => { setMode("signup"); setError(""); }} testID="login-tab-signup">
            <AppText style={[styles.tabText, mode === "signup" && styles.tabTextOn]}>{t("auth.title_signup")}</AppText>
          </Pressable>
        </View>
        {mode === "signup" ? <Input label={t("auth.name")} value={name} onChangeText={setName} autoCapitalize="words" testID="auth-name" /> : null}
        <Input label={t("auth.email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} testID="auth-email" />
        <View>
          <Input label={t("auth.password")} value={password} onChangeText={setPassword} secureTextEntry={!showPw} autoCapitalize="none" autoCorrect={false} testID="auth-password" />
          <Pressable onPress={() => setShowPw(!showPw)} style={styles.showPw} testID="auth-show-password">
            <AppText style={styles.legalLink}>{showPw ? t("auth.hide") : t("auth.show")}</AppText>
          </Pressable>
        </View>
        {error ? <AppText style={styles.error} testID="auth-error">{error}</AppText> : null}
        {error && detail ? <AppText style={styles.detail} selectable testID="auth-detail">{t("auth.details")}: {detail}</AppText> : null}
        <Button label={mode === "signup" ? t("auth.signup_btn") : t("auth.login_btn")} onPress={onEmail} loading={busy === "email"} disabled={!!busy} testID="auth-submit" />
        {mode === "login" ? (
          <Pressable onPress={() => router.push("/forgot-password")} style={{ alignSelf: "center" }} testID="auth-forgot">
            <AppText style={styles.legalLink}>{t("auth.forgot")}</AppText>
          </Pressable>
        ) : null}
          </>
        )}
        {cfg?.phone || useFb ? (
          <Pressable onPress={() => setMethod(method === "phone" ? "email" : "phone")} style={{ alignSelf: "center" }} testID="login-toggle-method">
            <AppText style={styles.legalLink}>{method === "phone" ? t("phone.use_email") : t("phone.use_phone")}</AppText>
          </Pressable>
        ) : null}
        {cfg?.google || useFb ? (
          <>
            <View style={styles.orRow}><View style={styles.orLine} /><AppText style={styles.legalText}>{t("auth.or")}</AppText><View style={styles.orLine} /></View>
            <Button label={t("login.continue_google")} icon="logo-google" variant="secondary" onPress={onGoogle} loading={busy === "google"} disabled={!!busy} testID="google-signin-button" />
          </>
        ) : null}
        <View style={styles.legalRow}>
          <AppText style={styles.legalText}>{t("login.by_continuing")} </AppText>
          <Pressable onPress={() => router.push("/legal?tab=privacy")} testID="login-privacy-link">
            <AppText style={styles.legalLink}>{t("login.privacy")}</AppText>
          </Pressable>
          <AppText style={styles.legalText}> {t("login.and")} </AppText>
          <Pressable onPress={() => router.push("/legal?tab=terms")} testID="login-terms-link">
            <AppText style={styles.legalLink}>{t("login.terms")}</AppText>
          </Pressable>
        </View>
        <Pressable onPress={() => router.push("/about")} style={{ alignSelf: "center" }} testID="login-about-link">
          <AppText style={styles.legalLink}>{t("auth.about_link")}</AppText>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, backgroundColor: colors.surface },
  hero: { height: "34%", width: "100%", justifyContent: "flex-end" },
  heroImg: { ...StyleAbsolute() },
  scrim: { ...StyleAbsolute() },
  langToggle: { position: "absolute", right: spacing.lg },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  langText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  heroText: { padding: spacing.xl, gap: spacing.xs },
  brand: { color: "#FFFFFF", fontSize: 40, fontWeight: "800" },
  tagline: { color: "#E2E8F0", fontSize: 18, fontWeight: "600" },
  body: {
    padding: spacing.xl,
    gap: spacing.lg,
    flexGrow: 1,
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    marginTop: -radius.lg,
    ...shadow1,
  },
  tabs: { flexDirection: "row", backgroundColor: colors.surfaceSecondary, borderRadius: radius.pill, padding: 4 },
  tab: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.pill, alignItems: "center" },
  tabOn: { backgroundColor: colors.brandPrimary },
  tabText: { fontWeight: "700", color: colors.muted, fontSize: 15 },
  tabTextOn: { color: colors.onBrandPrimary },
  showPw: { position: "absolute", right: spacing.md, top: 34, padding: spacing.sm },
  orRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  orLine: { flex: 1, height: 1, backgroundColor: colors.divider },
  error: { color: colors.error, fontWeight: "700", fontSize: 14 },
  detail: { color: colors.muted, fontSize: 12 },
  legalRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center" },
  legalText: { color: colors.muted, fontSize: 13 },
  legalLink: { color: colors.brandPrimary, fontSize: 13, fontWeight: "700" },
}));

function StyleAbsolute() {
  return { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 };
}
